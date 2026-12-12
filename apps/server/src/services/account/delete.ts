import type { Db } from '../../db/client.js'

// The account deletion's two database steps (ADR 0018 §3).

// Step 1, in the caller's own transaction: delete_own_account() deletes the
// users row named by app_user_id(), so the cascade empties every user table,
// deletes the account's rate counters and writes the outbox row. Once this
// resolves, the transaction has committed and the data is gone.
//
// Answers the deleted subject, for Kinde's delete, or null if the account
// was already gone. The subject is never logged (ADR 0018 §7).
export const deleteOwnAccount = (db: Db, userId: string): Promise<string | null> =>
  db.withUser(userId, async (tx) => {
    const { rows } = await tx.query<{ subject: string | null }>(
      'select delete_own_account() as subject',
    )
    return rows[0]!.subject
  })

// Step 2's record, once Kinde has confirmed its delete. The users row is gone,
// so there is no user to set: the definer function takes the subject.
export const recordIdentityDeleted = async (db: Db, subject: string): Promise<void> => {
  await db.withAnonymous((tx) => tx.query('select record_identity_deleted($1)', [subject]))
}
