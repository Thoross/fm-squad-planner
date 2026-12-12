import { Hono } from 'hono'
import type { TokenVerifier } from '../../auth/verifier.js'
import { JwksUnavailableError } from '../../auth/jwks.js'
import type { Db } from '../../db/client.js'
import { errorEnvelope, malformed } from '../../http/envelope.js'
import type { ApiEnv } from '../../http/env.js'
import type { IpCounter } from '../../http/ip-limit.js'
import type { Logger } from '../../logger/index.js'

// POST /v1/identity-events: Kinde's webhook (ADR 0014 step 4). The body is an
// event as a JWT, signed with the keys that sign access tokens.
//
// Any non-2xx makes Kinde send the event again. The delete is idempotent, so a
// repeated webhook-id needs no record of the ids already seen.

// Kinde retries for about 13.5 hours and the event's timestamp may not move,
// so a shorter cutoff would refuse its own retries. The daily sweep covers an
// event older than this.
const MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1000
const CLOCK_SKEW_MS = 60 * 1000

// An access token verifies under the same keys, but carries no `timestamp`, so
// it fails here rather than being read as an event.
const isFresh = (timestamp: unknown, now: Date): boolean => {
  if (typeof timestamp !== 'string') return false
  const age = now.getTime() - Date.parse(timestamp)
  return age >= -CLOCK_SKEW_MS && age <= MAX_EVENT_AGE_MS
}

const subjectOf = (data: unknown): string | undefined => {
  const id = (data as { user?: { id?: unknown } } | null | undefined)?.user?.id
  return typeof id === 'string' && id.length > 0 ? id : undefined
}

export const createIdentityEvents = (
  db: Db,
  verifier: TokenVerifier | undefined,
  failures: IpCounter,
  log: Logger,
  now: () => Date,
) => {
  const events = new Hono<ApiEnv>()

  events.post('/', async (c) => {
    let event
    try {
      event = await verifier?.verifyEvent((await c.req.text()).trim())
    } catch (error) {
      // An outage, not a forgery: Kinde's retry brings the event back.
      if (error instanceof JwksUnavailableError) {
        return errorEnvelope(c, 503, 'unavailable', 'identity provider unavailable')
      }
      throw error
    }
    if (event === undefined || !isFresh(event.timestamp, now())) {
      // Signed but refused: forged events never log this, so it means Kinde's
      // format is not what we expect, or an old event or access token was sent.
      if (event !== undefined) log.warning('event timestamp refused', { kind: 'identity_event' })
      failures.hit(c.get('clientIp'))
      return errorEnvelope(c, 401, 'unauthenticated', 'event not accepted')
    }
    if (event.type !== 'user.deleted') return c.body(null, 204)

    const subject = subjectOf(event.data)
    if (subject === undefined) {
      log.error('user.deleted event names no user', { kind: 'identity_event' })
      return malformed(c, 'the event names no user')
    }
    await db.withAnonymous((tx) => tx.query('select delete_user_by_subject($1)', [subject]))
    return c.body(null, 204)
  })

  return events
}
