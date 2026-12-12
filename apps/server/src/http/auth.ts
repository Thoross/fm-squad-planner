import type { Context, MiddlewareHandler } from 'hono'
import { JwksUnavailableError } from '../auth/jwks.js'
import type { TokenVerifier } from '../auth/verifier.js'
import type { Db } from '../db/client.js'
import type { AuthedEnv } from './env.js'
import { errorEnvelope } from './envelope.js'
import { accountLimitsFor, rateLimited, type RateLimiting } from './rate-limit.js'

// The API group's bearer step (ADR 0015 §3–4, ADR 0016 §4, ADR 0023 §8): verify
// the token, then, in resolve_user's own short transaction before any withUser,
// resolve its subject to users.id and hit the account's count limits. The
// handler then reads the caller from c.get('userId').
//
// The count limits come here, before any body step, so an over-limit request
// is refused before its body is read. CORS ran earlier, so the browser can read
// the 429. Attempts count: a request refused later still spent its count.
//
// Every auth refusal is the same 401: no token, a bad one, and a subject in the
// deletion outbox look alike, so the answer reveals nothing about which
// accounts are being deleted. Neither the token nor the subject is logged.

const BEARER = /^Bearer +(\S+)$/i

const unauthenticated = (c: Context) => {
  c.header('WWW-Authenticate', 'Bearer')
  return errorEnvelope(c, 401, 'unauthenticated', 'authentication required')
}

// `verifier` is undefined when the environment sets no auth config. Every
// bearer is then refused, which is the fail-closed reading of a missing value.
export function bearerAuth(
  verifier: TokenVerifier | undefined,
  db: Db,
  limiting: RateLimiting,
): MiddlewareHandler<AuthedEnv> {
  const { limits, now, signal } = limiting
  return async (c, next) => {
    const token = BEARER.exec(c.req.header('Authorization') ?? '')?.[1]
    if (token === undefined || verifier === undefined) return unauthenticated(c)

    let subject: string | undefined
    try {
      subject = await verifier.verify(token)
    } catch (error) {
      // The issuer is down and no keys are cached. That is an outage, not a bad
      // token: a 401 here would sign every user out.
      if (error instanceof JwksUnavailableError) {
        return errorEnvelope(c, 503, 'unavailable', 'identity provider unavailable')
      }
      throw error
    }
    if (subject === undefined) return unauthenticated(c)

    const resolution = await db.resolveUser(subject, {
      at: now(),
      ip: c.get('clientIp'),
      newAccountsPerIp: limits.newAccountsPerIp,
      newAccounts: limits.newAccounts,
      accountLimits: accountLimitsFor(c, limits),
    })
    if (resolution.kind === 'unknown') return unauthenticated(c)
    if (resolution.newAccounts !== undefined) signal(limits.newAccounts, resolution.newAccounts)
    if (resolution.kind === 'refused') return rateLimited(c, resolution.refusal)
    if (resolution.refusal !== undefined) return rateLimited(c, resolution.refusal)

    c.set('userId', resolution.userId)
    c.set('subject', subject)
    await next()
  }
}
