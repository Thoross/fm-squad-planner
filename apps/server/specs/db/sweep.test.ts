import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { createUser, deleteUsers } from '../fixtures/saveGraph.ts'

// The sweep's definer functions (ADR 0016 §2, ADR 0018 §4): the enumeration and
// outbox helpers only sweeper may call. Other specs share the database, so each
// case looks at its own rows only.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL

const SWEEP_FUNCTIONS = [
  'list_subjects()',
  'list_unconfirmed_identity_deletions()',
  'confirm_identity_deletion(text)',
  'purge_identity_deletions(interval)',
]

describe.skipIf(!appUrl || !ownerUrl || !sweeperUrl)('the sweep functions', () => {
  let sweeper: Db
  let owner: pg.Client
  const userIds: string[] = []
  const subjects: string[] = []

  const outboxRow = async (identityDeletedAt: string | null) => {
    const subject = `kp_sweep_${randomUUID()}`
    subjects.push(subject)
    await owner.query(
      `insert into pending_identity_deletions (subject, requested_at, identity_deleted_at)
       values ($1, now() - interval '1 hour', $2::timestamptz)`,
      [subject, identityDeletedAt],
    )
    return subject
  }
  const outboxOf = async (subject: string) =>
    (
      await owner.query<{ identity_deleted_at: Date | null }>(
        'select identity_deleted_at from pending_identity_deletions where subject = $1',
        [subject],
      )
    ).rows
  const column = async (sql: string, params: unknown[] = []) =>
    sweeper.withAnonymous(async (tx) => (await tx.query(sql, params)).rows.map((r) => r.s))

  beforeAll(async () => {
    sweeper = createDb(sweeperUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  afterAll(async () => {
    await deleteUsers(owner, userIds)
    await owner.query('delete from pending_identity_deletions where subject = any($1::text[])', [
      subjects,
    ])
    await owner.end()
    await sweeper.close()
  })

  it.each(SWEEP_FUNCTIONS)(
    '%s is a definer function with a fixed search_path, for sweeper and not app',
    async (signature) => {
      const { rows } = await owner.query(
        `select p.prosecdef, p.proconfig,
                has_function_privilege('app', p.oid, 'EXECUTE') as app,
                has_function_privilege('sweeper', p.oid, 'EXECUTE') as sweeper
           from pg_proc p where p.oid = $1::regprocedure`,
        [signature],
      )
      expect(rows).toEqual([
        {
          prosecdef: true,
          proconfig: ['search_path=pg_catalog, public'],
          app: false,
          sweeper: true,
        },
      ])
    },
  )

  it('app is refused when it calls one', async () => {
    const app = createDb(appUrl!)
    try {
      await expect(app.withAnonymous((tx) => tx.query('select list_subjects()'))).rejects.toThrow(
        /permission denied/,
      )
    } finally {
      await app.close()
    }
  })

  it('list_subjects lists every local subject', async () => {
    const userId = await createUser(owner)
    userIds.push(userId)
    const { rows } = await owner.query<{ subject: string }>(
      'select subject from users where id = $1',
      [userId],
    )

    expect(await column('select list_subjects() as s')).toContain(rows[0]!.subject)
  })

  it('list_unconfirmed_identity_deletions lists the rows Kinde has not confirmed', async () => {
    const open = await outboxRow(null)
    const confirmed = await outboxRow(new Date().toISOString())

    const listed = await column('select list_unconfirmed_identity_deletions() as s')
    expect(listed).toContain(open)
    expect(listed).not.toContain(confirmed)
  })

  it('confirm_identity_deletion sets a null time and keeps one already set', async () => {
    const open = await outboxRow(null)
    // Recent, so a sweep spec running alongside does not purge it.
    const earlier = new Date(Date.now() - 5 * 60_000).toISOString()
    const confirmed = await outboxRow(earlier)

    await column('select confirm_identity_deletion($1)::text as s', [open])
    await column('select confirm_identity_deletion($1)::text as s', [confirmed])
    await column('select confirm_identity_deletion($1)::text as s', [`kp_absent_${randomUUID()}`])

    expect((await outboxOf(open))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    expect(await outboxOf(confirmed)).toEqual([{ identity_deleted_at: new Date(earlier) }])
  })

  it('purge_identity_deletions removes only rows confirmed longer ago than its interval', async () => {
    const old = await outboxRow(new Date(Date.now() - 18 * 60_000).toISOString())
    const young = await outboxRow(new Date(Date.now() - 16 * 60_000).toISOString())
    const open = await outboxRow(null)

    // A sweep spec running alongside may purge the old row first, so the count
    // it answers is only a number here; the rows show what was purged.
    const [purged] = await column('select purge_identity_deletions($1::interval) as s', [
      '17 minutes',
    ])

    expect(typeof purged).toBe('number')
    expect(await outboxOf(old)).toEqual([])
    expect(await outboxOf(young)).toHaveLength(1)
    expect(await outboxOf(open)).toHaveLength(1)
  })
})
