// The data layer's only path to SQL (ADR 0016 §4). The pool is created here
// and not exported, so nothing outside this module can check out a connection.
// Every query runs inside one of the two functions below, reads included.
//
// Connects through the pooled endpoint (PgBouncer, transaction mode), so the
// only per-user state is transaction-local: set_config(..., true) below.

import pg from 'pg'
import type { Limit, Refusal } from '../limits.js'
import { isUuid } from '../utils/uuid.js'
import { hitLimits, ipKey } from './rate-counters.js'

// The only object a query runs through. It exposes query and nothing else, so
// no caller can reach the underlying client or take a second connection.
export interface Tx {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<R>>
}

export interface Db {
  // Runs fn in a transaction with app.user_id set for row-level security.
  withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T>
  // Runs fn in a transaction with no user set. app_user_id() is NULL, so RLS
  // matches nothing. Used for the startup check and the wake query, which read
  // no user data.
  withAnonymous<T>(fn: (tx: Tx) => Promise<T>): Promise<T>
  // A verified token's subject to its users.id, creating the mirror row on first
  // sight (ADR 0014), and the account's count limits hit. Runs in its own short
  // transaction, before the request's withUser (ADR 0016 §4, ADR 0023 §8).
  resolveUser(subject: string, admission: Admission): Promise<Resolution>
  close(): Promise<void>
}

// What resolve_user's transaction checks besides the subject (ADR 0023 §2, §3).
export interface Admission {
  readonly at: Date
  // CF-Connecting-IP, trusted after the origin check. Counted only if this
  // call would create the account.
  readonly ip: string | undefined
  readonly newAccountsPerIp: Limit
  readonly newAccounts: Limit
  // The account's count limits for this request, each hit once.
  readonly accountLimits: readonly Limit[]
}

export type Resolution =
  // `refusal` is set when one of the account's count limits refused.
  | { kind: 'user'; userId: string; refusal: Refusal | undefined; newAccounts?: number }
  // A first call over a new-account limit: no row was created.
  | { kind: 'refused'; refusal: Refusal; newAccounts?: number }
  // No usable subject, or one in the deletion outbox.
  | { kind: 'unknown' }

type ResolvedRow = {
  id: string | null
  refused_scope: 'ip' | 'global' | null
  retry_after: number | null
  new_accounts: string | null
}

export const createDb = (connectionString: string): Db => {
  const pool = new pg.Pool({ connectionString, max: 5 })

  const run = async <T>(userId: string | undefined, fn: (tx: Tx) => Promise<T>): Promise<T> => {
    const client = await pool.connect()
    // pg emits 'error' on a checked-out client whose connection drops (a killed
    // backend, a compute suspend). With no listener that is an uncaught exception
    // and takes the process down. The failing query rejects anyway, so the
    // listener only has to exist. The pool listens while the client is idle.
    const ignoreDrop = () => {}
    client.on('error', ignoreDrop)
    let failed = false
    try {
      await client.query('begin')
      if (userId !== undefined) {
        await client.query("select set_config('app.user_id', $1, true)", [userId])
      }
      const result = await fn({
        query: (text, params) => client.query(text, params),
      })
      await client.query('commit')
      return result
    } catch (error) {
      failed = true
      // If the rollback itself fails, the connection state is unknown: destroy it below.
      await client.query('rollback').catch(() => {})
      throw error
    } finally {
      // release(true) discards the connection instead of returning it to the pool.
      client.off('error', ignoreDrop)
      client.release(failed)
    }
  }

  return {
    withUser: async (userId, fn) => {
      if (!isUuid(userId)) throw new TypeError('withUser needs a UUID user id')
      return run(userId, fn)
    },
    withAnonymous: (fn) => run(undefined, fn),
    resolveUser: (subject, admission) =>
      run(undefined, async (tx): Promise<Resolution> => {
        const { rows } = await tx.query<ResolvedRow>(
          'select * from resolve_user($1, $2, $3, $4, $5, $6, $7)',
          [
            subject,
            ipKey(admission.ip),
            admission.at,
            admission.newAccountsPerIp.name,
            admission.newAccountsPerIp.max,
            admission.newAccounts.name,
            admission.newAccounts.max,
          ],
        )
        const row = rows[0]!
        const newAccounts =
          row.new_accounts === null ? {} : { newAccounts: Number(row.new_accounts) }
        if (row.refused_scope !== null) {
          const limit =
            row.refused_scope === 'ip' ? admission.newAccountsPerIp : admission.newAccounts
          return {
            kind: 'refused',
            refusal: { reason: limit.reason, scope: limit.scope, retryAfter: row.retry_after! },
            ...newAccounts,
          }
        }
        if (row.id === null) return { kind: 'unknown' }
        const userId = row.id
        const { refusal } = await hitLimits(
          tx,
          admission.accountLimits.map((limit) => ({ limit, key: userId, amount: 1 })),
          admission.at,
        )
        return { kind: 'user', userId, refusal, ...newAccounts }
      }),
    close: () => pool.end(),
  }
}
