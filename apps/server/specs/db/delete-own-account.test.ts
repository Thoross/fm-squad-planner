import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { GRAPH_TABLES, createUser, deleteUsers, seedSaveGraph } from '../fixtures/saveGraph.ts'

// delete_own_account and record_identity_deleted (ADR 0018 §3, ADR 0016 §2),
// called as the app role. The owner connection arranges the rows and reads
// them back, since app cannot read the identity tables or another user's rows.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl || !sweeperUrl)('delete_own_account', () => {
  let db: Db
  let owner: pg.Client
  const userIds: string[] = []

  const subjectOf = async (userId: string): Promise<string> =>
    (await owner.query<{ subject: string }>('select subject from users where id = $1', [userId]))
      .rows[0]!.subject

  const newAccount = async () => {
    const userId = await createUser(owner)
    userIds.push(userId)
    const subject = await subjectOf(userId)
    await seedSaveGraph(owner, userId)
    await owner.query(
      `insert into rate_counters (scope_key, limit_name, window_start, count)
       values ($1, 'requests', date_trunc('minute', now()), 3),
              ($1, 'read_bytes', date_trunc('day', now()), 100)`,
      [userId],
    )
    return { userId, subject }
  }

  // Every user table's rows for the user. Tables below a save reach the user
  // through their own user_id column, which every user table carries.
  const rowsOf = async (userId: string): Promise<Record<string, number>> => {
    const counts: Record<string, number> = {}
    for (const table of GRAPH_TABLES) {
      const { rows } = await owner.query<{ n: number }>(
        `select count(*)::int as n from ${table} where user_id = $1`,
        [userId],
      )
      counts[table] = rows[0]!.n
    }
    return counts
  }
  const countersOf = async (userId: string) =>
    (
      await owner.query<{ n: number }>(
        'select count(*)::int as n from rate_counters where scope_key = $1',
        [userId],
      )
    ).rows[0]!.n
  const outboxOf = async (subject: string) =>
    (
      await owner.query<{ requested_at: Date; identity_deleted_at: Date | null }>(
        'select requested_at, identity_deleted_at from pending_identity_deletions where subject = $1',
        [subject],
      )
    ).rows
  const usersWith = async (userId: string) =>
    (await owner.query('select 1 from users where id = $1', [userId])).rowCount

  const deleteOwn = (userId: string) =>
    db.withUser(userId, async (tx) => {
      const { rows } = await tx.query<{ subject: string | null }>(
        'select delete_own_account() as subject',
      )
      return rows[0]!.subject
    })

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  afterAll(async () => {
    const subjects = (
      await owner.query<{ subject: string }>(
        'select subject from pending_identity_deletions where subject like $1',
        ['kp_test_%'],
      )
    ).rows.map((r) => r.subject)
    await deleteUsers(owner, userIds)
    await owner.query('delete from rate_counters where scope_key = any($1::text[])', [userIds])
    await owner.query('delete from pending_identity_deletions where subject = any($1::text[])', [
      subjects,
    ])
    await owner.end()
    await db.close()
  })

  it('is a SECURITY DEFINER function with a fixed search_path, for app and not sweeper', async () => {
    const { rows } = await owner.query(
      `select p.proname, p.prosecdef, p.proconfig, pg_get_function_result(p.oid) as result,
              has_function_privilege('app', p.oid, 'EXECUTE') as app,
              has_function_privilege('sweeper', p.oid, 'EXECUTE') as sweeper
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('delete_own_account', 'record_identity_deleted')
        order by p.proname`,
    )
    const fixed = { prosecdef: true, proconfig: ['search_path=pg_catalog, public'], app: true }
    expect(rows).toEqual([
      { proname: 'delete_own_account', result: 'text', sweeper: false, ...fixed },
      { proname: 'record_identity_deleted', result: 'void', sweeper: false, ...fixed },
    ])
  })

  it("empties every user table of the caller's rows and returns the subject", async () => {
    const { userId, subject } = await newAccount()
    expect(Object.values(await rowsOf(userId)).every((n) => n > 0)).toBe(true)

    expect(await deleteOwn(userId)).toBe(subject)

    expect(await usersWith(userId)).toBe(0)
    expect(Object.values(await rowsOf(userId)).every((n) => n === 0)).toBe(true)
  })

  it("deletes the account's rate counter rows", async () => {
    const { userId } = await newAccount()
    expect(await countersOf(userId)).toBe(2)
    await deleteOwn(userId)
    expect(await countersOf(userId)).toBe(0)
  })

  it('writes the outbox row with the subject, requested now, not yet deleted at Kinde', async () => {
    const { userId, subject } = await newAccount()
    const before = (await owner.query<{ now: Date }>('select now()')).rows[0]!.now

    await deleteOwn(userId)

    const outbox = await outboxOf(subject)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]!.identity_deleted_at).toBeNull()
    expect(outbox[0]!.requested_at.getTime()).toBeGreaterThanOrEqual(before.getTime())
  })

  it('cannot reach another user: their rows, counters and identity stay', async () => {
    const caller = await newAccount()
    const other = await newAccount()
    const otherRows = await rowsOf(other.userId)

    await deleteOwn(caller.userId)

    expect(await usersWith(other.userId)).toBe(1)
    expect(await rowsOf(other.userId)).toEqual(otherRows)
    expect(await countersOf(other.userId)).toBe(2)
    expect(await outboxOf(other.subject)).toEqual([])
  })

  it('takes no argument, so it cannot be pointed at another user', async () => {
    const { rows } = await owner.query<{ args: string }>(
      `select pg_get_function_arguments(p.oid) as args
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'delete_own_account'`,
    )
    expect(rows).toEqual([{ args: '' }])
  })

  it('deletes nothing and returns null with no user set', async () => {
    const { userId } = await newAccount()
    const { rows } = await db.withAnonymous((tx) =>
      tx.query<{ subject: string | null }>('select delete_own_account() as subject'),
    )
    expect(rows).toEqual([{ subject: null }])
    expect(await usersWith(userId)).toBe(1)
  })

  it('returns null, and writes no outbox row, for an account already deleted', async () => {
    const { userId, subject } = await newAccount()
    await deleteOwn(userId)
    expect(await deleteOwn(userId)).toBeNull()
    expect(await outboxOf(subject)).toHaveLength(1)
  })

  it('leaves the outbox row in place when the caller is already in it', async () => {
    const { userId, subject } = await newAccount()
    await owner.query(
      `insert into pending_identity_deletions (subject, requested_at)
       values ($1, '2026-01-01T00:00:00Z')`,
      [subject],
    )
    expect(await deleteOwn(userId)).toBe(subject)
    expect((await outboxOf(subject))[0]!.requested_at.toISOString()).toBe(
      '2026-01-01T00:00:00.000Z',
    )
  })

  it('keeps the data when its transaction rolls back', async () => {
    const { userId } = await newAccount()
    await expect(
      db.withUser(userId, async (tx) => {
        await tx.query('select delete_own_account()')
        throw new Error('later failure')
      }),
    ).rejects.toThrow('later failure')
    expect(await usersWith(userId)).toBe(1)
  })

  describe('record_identity_deleted', () => {
    const record = (subject: string) =>
      db.withAnonymous((tx) => tx.query('select record_identity_deleted($1)', [subject]))

    it("sets identity_deleted_at on the subject's outbox row", async () => {
      const { userId, subject } = await newAccount()
      await deleteOwn(userId)
      await record(subject)
      expect((await outboxOf(subject))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    })

    it('never moves a time already set', async () => {
      const { userId, subject } = await newAccount()
      await deleteOwn(userId)
      await owner.query(
        `update pending_identity_deletions set identity_deleted_at = '2026-01-01T00:00:00Z'
          where subject = $1`,
        [subject],
      )
      await record(subject)
      expect((await outboxOf(subject))[0]!.identity_deleted_at!.toISOString()).toBe(
        '2026-01-01T00:00:00.000Z',
      )
    })

    it('creates no row for a subject outside the outbox', async () => {
      const subject = `kp_test_${randomUUID()}`
      await record(subject)
      expect(await outboxOf(subject)).toEqual([])
    })
  })
})
