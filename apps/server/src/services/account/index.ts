import { Hono } from 'hono'
import type { Db } from '../../db/client.js'
import type { AuthedEnv } from '../../http/env.js'
import { errorEnvelope, malformed } from '../../http/envelope.js'
import { jsonBody } from '../../http/jsonBody.js'
import { countedAs } from '../../http/rate-limit.js'
import type { KindeManagement } from '../../kinde/management.js'
import type { Logger } from '../../logger/index.js'
import { deleteOwnAccount, recordIdentityDeleted } from './delete.js'

// The account routes (ADR 0018, ADR 0019). They are mounted in the API group,
// so the bearer step has run and c.get('userId') is the caller.
//
// `kinde` is undefined when the environment sets no Kinde config. A deletion
// then leaves the identity's delete to the sweep, as a Kinde outage does, and
// a password change answers 503, as it does when Kinde fails.

// ADR 0018 §2's confirmation. The shared package's DeleteAccountRequest is
// not released yet, so the server checks it here. TODO(shared): use the
// package's schema once it ships.
const CONFIRMATION = 'delete-account'

const isConfirmed = (body: unknown): boolean =>
  body !== null &&
  typeof body === 'object' &&
  !Array.isArray(body) &&
  (body as Record<string, unknown>)['confirm'] === CONFIRMATION

export const createAccount = (db: Db, kinde: KindeManagement | undefined, log: Logger) => {
  const account = new Hono<AuthedEnv>()

  // Best effort, after the commit (ADR 0018 §3 step 2). Nothing here may
  // fail the request: the deletion has already happened. A failure leaves
  // identity_deleted_at null, and the sweep retries the delete. Only the
  // users.id and an error kind are logged, never the subject.
  const deleteIdentity = async (userId: string, subject: string): Promise<void> => {
    if (kinde === undefined || !(await kinde.deleteUser(subject))) {
      log.warning('identity delete left to the sweep', { kind: 'kinde', user_id: userId })
      return
    }
    try {
      await recordIdentityDeleted(db, subject)
    } catch {
      log.error('identity delete not recorded', { kind: 'outbox', user_id: userId })
    }
  }

  // DELETE /v1/account {"confirm": "delete-account"} → 204 (ADR 0018 §2).
  // No re-authentication. A refusal before or during the commit changed
  // nothing, so a retry is safe; a retry after it gets 401 from the bearer
  // step, since the subject is in the outbox.
  account.delete('/', async (c) => {
    if (!isConfirmed(await jsonBody(c))) {
      return malformed(c, `the body must be {"confirm": "${CONFIRMATION}"}`)
    }
    const userId = c.get('userId')
    const subject = await deleteOwnAccount(db, userId)
    if (subject !== null) await deleteIdentity(userId, subject)
    return c.body(null, 204)
  })

  // POST /v1/account/password-change, no body → 204 (ADR 0019 §2). Kinde asks
  // for a new password at the next sign-in, and the client sends the user
  // there. Unlike the deletion, a Kinde failure fails the request: nothing
  // local has happened, so there is nothing to finish later. It opens no
  // transaction of its own, and setting the flag twice does no harm.
  account.post(
    '/password-change',
    countedAs('passwordChangePerHour', 'passwordChangePerDay'),
    async (c) => {
      if (kinde === undefined || !(await kinde.requestPasswordReset(c.get('subject')))) {
        log.warning('password change not started', { kind: 'kinde', user_id: c.get('userId') })
        return errorEnvelope(c, 503, 'unavailable', 'identity provider unavailable')
      }
      return c.body(null, 204)
    },
  )

  return account
}
