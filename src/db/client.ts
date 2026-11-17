// The data layer's only path to SQL (ADR 0016 §4). The pool is created here
// and not exported, so nothing outside this module can check out a connection.
// Every query runs inside one of the two functions below, reads included.
//
// Connects through the pooled endpoint (PgBouncer, transaction mode), so the
// only per-user state is transaction-local: set_config(..., true) below.

import pg from 'pg'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
  // sight (ADR 0014). Null for a subject in the deletion outbox. Runs in its own
  // short transaction, before the request's withUser (ADR 0016 §4).
  resolveUser(subject: string): Promise<string | null>
  close(): Promise<void>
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
      if (!UUID.test(userId)) throw new TypeError('withUser needs a UUID user id')
      return run(userId, fn)
    },
    withAnonymous: (fn) => run(undefined, fn),
    resolveUser: async (subject) => {
      const { rows } = await run(undefined, (tx) =>
        tx.query<{ id: string | null }>('select resolve_user($1) as id', [subject]),
      )
      return rows[0]!.id
    },
    close: () => pool.end(),
  }
}
