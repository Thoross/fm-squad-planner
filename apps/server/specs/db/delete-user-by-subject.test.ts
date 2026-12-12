import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { GRAPH_TABLES, createUser, deleteUsers, seedSaveGraph } from '../fixtures/saveGraph.ts'
import { testAdmission } from '../fixtures/limits.ts'

// delete_user_by_subject (ADR 0016 §2, ADR 0018 §8), called as app, the
// webhook's role, and as sweeper. The owner connection arranges and reads back.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl || !sweeperUrl)('delete_user_by_subject', () => {
  let app: Db
  let sweeper: Db
  let owner: pg.Client
  const userIds: string[] = []
  const subjects: string[] = []

  const newAccount = async () => {
    const userId = await createUser(owner)
    const { rows } = await owner.query<{ subject: string }>(
      'select subject from users where id = $1',
      [userId],
    )
    const subject = rows[0]!.subject
    userIds.push(userId)
    subjects.push(subject)
    await seedSaveGraph(owner, userId)
    await owner.query(
      `insert into rate_counters (scope_key, limit_name, window_start, count)
       values ($1, 'requests', date_trunc('minute', now()), 3)`,
      [userId],
    )
    return { userId, subject }
  }

  // The rows left in every table that holds the account.
  const rowsOf = async (userId: string) => {
    const counts: Record<string, number> = {}
    const count = async (name: string, where: string) => {
      const { rows } = await owner.query<{ n: number }>(
        `select count(*)::int as n from ${name} where ${where} = $1`,
        [userId],
      )
      counts[name] = rows[0]!.n
    }
    for (const table of GRAPH_TABLES) await count(table, 'user_id')
    await count('users', 'id')
    await count('rate_counters', 'scope_key')
    return Object.values(counts)
  }
  const outboxOf = async (subject: string) =>
    (
      await owner.query<{ requested_at: Date; identity_deleted_at: Date | null }>(
        'select requested_at, identity_deleted_at from pending_identity_deletions where subject = $1',
        [subject],
      )
    ).rows
  const remove = (db: Db, subject: string) =>
    db.withAnonymous((tx) => tx.query('select delete_user_by_subject($1)', [subject]))

  beforeAll(async () => {
    app = createDb(appUrl!)
    sweeper = createDb(sweeperUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  afterAll(async () => {
    await deleteUsers(owner, userIds)
    await owner.query('delete from rate_counters where scope_key = any($1::text[])', [userIds])
    await owner.query('delete from pending_identity_deletions where subject = any($1::text[])', [
      subjects,
    ])
    await owner.end()
    await app.close()
    await sweeper.close()
  })

  it('is a SECURITY DEFINER function with a fixed search_path, for app and sweeper only', async () => {
    const { rows } = await owner.query(
      `select p.prosecdef, p.proconfig,
              has_function_privilege('app', p.oid, 'EXECUTE') as app,
              has_function_privilege('sweeper', p.oid, 'EXECUTE') as sweeper,
              exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'delete_user_by_subject'`,
    )
    expect(rows).toEqual([
      {
        prosecdef: true,
        proconfig: ['search_path=pg_catalog, public'],
        app: true,
        sweeper: true,
        public: false,
      },
    ])
  })

  it.each(['app', 'sweeper'] as const)(
    'removes the account, its data and its counters, called as %s, and nobody else',
    async (role) => {
      const account = await newAccount()
      const other = await newAccount()
      const before = await rowsOf(other.userId)
      expect((await rowsOf(account.userId)).every((n) => n > 0)).toBe(true)

      await remove(role === 'app' ? app : sweeper, account.subject)

      expect((await rowsOf(account.userId)).every((n) => n === 0)).toBe(true)
      expect(await rowsOf(other.userId)).toEqual(before)
      expect(await outboxOf(other.subject)).toEqual([])
    },
  )

  it('stops a token that outlives the identity from creating the account again', async () => {
    const { subject } = await newAccount()
    await remove(app, subject)
    expect((await outboxOf(subject))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    expect(await app.resolveUser(subject, testAdmission())).toEqual({ kind: 'unknown' })
  })

  it('changes nothing the second time', async () => {
    const { subject } = await newAccount()
    await remove(app, subject)
    const outbox = await outboxOf(subject)
    await remove(app, subject)
    expect(await outboxOf(subject)).toEqual(outbox)
  })

  it('keeps a subject with no row yet from creating an account', async () => {
    const subject = `kp_test_${randomUUID()}`
    subjects.push(subject)
    await remove(app, subject)
    expect((await outboxOf(subject))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    expect(await app.resolveUser(subject, testAdmission())).toEqual({ kind: 'unknown' })
  })

  it('records the Kinde delete on the outbox row of an account already gone, keeping when it was requested', async () => {
    const subject = `kp_test_${randomUUID()}`
    subjects.push(subject)
    await owner.query(
      `insert into pending_identity_deletions (subject, requested_at)
       values ($1, '2026-01-01T00:00:00Z')`,
      [subject],
    )
    await remove(app, subject)
    const [row] = await outboxOf(subject)
    expect(row!.requested_at.toISOString()).toBe('2026-01-01T00:00:00.000Z')
    expect(row!.identity_deleted_at).toBeInstanceOf(Date)
  })
})
