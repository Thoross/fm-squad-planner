import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'

// ADR 0016 §6.3: the local setting must not survive onto the next transaction
// through PgBouncer. PGBOUNCER_APP_URL is the app role through PgBouncer in
// transaction mode with one server connection, so both transactions share a
// backend. The test checks that by comparing backend pids.
const url = process.env.PGBOUNCER_APP_URL

describe.skipIf(!url)('withUser through PgBouncer', () => {
  let db: Db

  beforeAll(() => {
    db = createDb(url!)
  })

  afterAll(async () => {
    await db.close()
  })

  it('does not leak the user id onto the next transaction on the same backend', async () => {
    const userA = randomUUID()

    const first = await db.withUser(userA, (tx) =>
      tx.query<{ pid: number; user: string }>(
        "select pg_backend_pid() as pid, current_setting('app.user_id', true) as user",
      ),
    )
    expect(first.rows[0]!.user).toBe(userA)

    const second = await db.withAnonymous((tx) =>
      tx.query<{ pid: number; user: string | null }>(
        "select pg_backend_pid() as pid, nullif(current_setting('app.user_id', true), '') as user",
      ),
    )

    expect(second.rows[0]!.pid).toBe(first.rows[0]!.pid)
    expect(second.rows[0]!.user).toBeNull()
  })

  it('does not leak between two withUser calls for different users', async () => {
    const userA = randomUUID()
    const userB = randomUUID()
    await db.withUser(userA, (tx) => tx.query('select 1'))
    const seen = await db.withUser(userB, (tx) =>
      tx.query<{ id: string }>('select app_user_id() as id'),
    )
    expect(seen.rows[0]!.id).toBe(userB)
  })
})
