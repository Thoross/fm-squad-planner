import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'

// These connect as the runtime roles, so RLS and grants apply the way they will
// in production. A superuser connection bypasses both and would prove nothing.
// APP_DATABASE_URL is the app role, direct; the database must have the real
// migrations applied.
const appUrl = process.env.APP_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL

describe.skipIf(!appUrl)('app_user_id and withUser as the app role', () => {
  let db: Db

  beforeAll(() => {
    db = createDb(appUrl!)
  })

  afterAll(async () => {
    await db.close()
  })

  it('returns NULL when no user is set (fails closed)', async () => {
    const { rows } = await db.withAnonymous((tx) => tx.query('select app_user_id() as id'))
    expect(rows[0]).toEqual({ id: null })
  })

  it('returns the user id inside withUser', async () => {
    const userId = randomUUID()
    const { rows } = await db.withUser(userId, (tx) => tx.query('select app_user_id() as id'))
    expect(rows[0]).toEqual({ id: userId })
  })

  it('does not carry the user id into the next transaction', async () => {
    const userId = randomUUID()
    await db.withUser(userId, (tx) => tx.query('select 1'))
    const { rows } = await db.withAnonymous((tx) => tx.query('select app_user_id() as id'))
    expect(rows[0]).toEqual({ id: null })
  })

  it('rolls back the transaction when the callback throws', async () => {
    const userId = randomUUID()
    await expect(
      db.withUser(userId, async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    // The connection is back in a clean state: a later query works and sees no user.
    const { rows } = await db.withAnonymous((tx) => tx.query('select app_user_id() as id'))
    expect(rows[0]).toEqual({ id: null })
  })

  it('discards the connection when the rollback itself fails', async () => {
    // Killing the backend mid-transaction fails the query and then the rollback.
    await expect(
      db.withAnonymous((tx) => tx.query('select pg_terminate_backend(pg_backend_pid())')),
    ).rejects.toThrow()
    // The dead connection was not returned to the pool: the next query works.
    const { rows } = await db.withAnonymous((tx) => tx.query('select 1 as ok'))
    expect(rows[0]).toEqual({ ok: 1 })
  })

  it('refuses a user id that is not a UUID', async () => {
    await expect(db.withUser('not-a-uuid', (tx) => tx.query('select 1'))).rejects.toThrow(TypeError)
  })

  it('cannot read the identity mirror', async () => {
    await expect(
      db.withUser(randomUUID(), (tx) => tx.query('select * from users')),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('cannot read the deletion outbox', async () => {
    await expect(
      db.withUser(randomUUID(), (tx) => tx.query('select * from pending_identity_deletions')),
    ).rejects.toMatchObject({ code: '42501' })
  })
})

describe.skipIf(!sweeperUrl)('the sweeper role', () => {
  let db: Db

  beforeAll(() => {
    db = createDb(sweeperUrl!)
  })

  afterAll(async () => {
    await db.close()
  })

  it('cannot read the identity mirror', async () => {
    await expect(db.withAnonymous((tx) => tx.query('select * from users'))).rejects.toMatchObject({
      code: '42501',
    })
  })
})
