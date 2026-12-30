import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test'
import { ACCESS_TOKEN_LIFETIME_S, CLOCK_TOLERANCE_S } from '@/auth/verifier.ts'
import { runMigrations } from '@/db/migrate.ts'
import { OUTBOX_PURGE_AFTER_S, runSweep } from '@/sweep/index.ts'
import { captureLog } from '../fixtures/captureLog.ts'
import { startKindeStub, type KindeStub } from '../fixtures/kindeStub.ts'
import { startNeonStub, type NeonStub } from '../fixtures/neonStub.ts'
import { createUser, deleteUsers } from '../fixtures/saveGraph.ts'
import { createScratchDatabase } from '../fixtures/scratchDatabase.ts'

// The daily sweep (ADR 0016 §3, ADR 0018 §4, ADR 0025 §5), run as its
// entrypoint runs it: the environment the bundle gives it, connected as
// sweeper, with Kinde and Neon stubbed. Other specs share the database, so
// Kinde lists their subjects as present and refuses to delete them: the sweep
// leaves their rows alone, and the assertions look at this spec's rows only.
const ownerUrl = process.env.TEST_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL
const appUrl = process.env.APP_DATABASE_URL
const isLocal =
  ownerUrl !== undefined && ['localhost', '127.0.0.1'].includes(new URL(ownerUrl).hostname)

describe.skipIf(!ownerUrl || !sweeperUrl || !appUrl)('runSweep', () => {
  let owner: pg.Client
  let kinde: KindeStub
  let neon: NeonStub
  const userIds: string[] = []
  const subjects = new Set<string>()
  // This spec's subjects that Kinde no longer has.
  const goneFromKinde = new Set<string>()

  const env = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
    DATABASE_URL: sweeperUrl,
    KINDE_URL: kinde.url,
    SWEEP_KINDE_CLIENT_ID: kinde.clientId,
    KINDE_CLIENT_SECRET: kinde.clientSecret,
    NEON_API_URL: neon.url,
    NEON_API_KEY: 'neon-key',
    NEON_PROJECT_ID: 'proj-1',
    ...overrides,
  })

  const subjectOf = async (userId: string) =>
    (await owner.query<{ subject: string }>('select subject from users where id = $1', [userId]))
      .rows[0]?.subject
  const newUser = async () => {
    const userId = await createUser(owner)
    userIds.push(userId)
    const subject = (await subjectOf(userId))!
    subjects.add(subject)
    return { userId, subject }
  }
  const outboxRow = async (minutesSinceConfirmed: number | null) => {
    const subject = `kp_sweep_${randomUUID()}`
    subjects.add(subject)
    await owner.query(
      `insert into pending_identity_deletions (subject, requested_at, identity_deleted_at)
       values ($1, now() - interval '1 day', now() - make_interval(mins => $2::int))`,
      [subject, minutesSinceConfirmed],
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
  const deletesOf = (subject: string) =>
    kinde.calls.filter((call) => call.method === 'DELETE' && call.query.id === subject)

  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  beforeEach(async () => {
    await kinde?.close()
    await neon?.close()
    kinde = await startKindeStub()
    neon = await startNeonStub()
    goneFromKinde.clear()
    // Kinde holds every subject in the database except this spec's gone ones.
    kinde.setUsers(async () => {
      const { rows } = await owner.query<{ subject: string }>(
        'select subject from users union select subject from pending_identity_deletions',
      )
      return rows.map((row) => row.subject).filter((subject) => !goneFromKinde.has(subject))
    })
    kinde.onCall(async (call) =>
      call.method === 'DELETE' && !subjects.has(call.query.id!) ? 'fail' : undefined,
    )
  })

  afterAll(async () => {
    await deleteUsers(owner, userIds)
    await owner.query('delete from pending_identity_deletions where subject = any($1::text[])', [
      [...subjects],
    ])
    await owner.end()
    await kinde.close()
    await neon.close()
  })

  it('purges after the access-token lifetime plus skew, 17 minutes', () => {
    expect(OUTBOX_PURGE_AFTER_S).toBe(ACCESS_TOKEN_LIFETIME_S + 2 * CLOCK_TOLERANCE_S)
    expect(OUTBOX_PURGE_AFTER_S).toBe(17 * 60)
  })

  it('brings the database and Kinde into step, and a second run changes nothing', async () => {
    const kept = await newUser()
    const gone = await newUser()
    goneFromKinde.add(gone.subject)
    const unconfirmed = await outboxRow(null)
    const unconfirmedGone = await outboxRow(null)
    goneFromKinde.add(unconfirmedGone)
    const old = await outboxRow(18)
    const young = await outboxRow(16)
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(true)

    // The retried delete reached Kinde and was confirmed. A subject Kinde
    // no longer has was confirmed without a delete.
    expect(deletesOf(unconfirmed)).toHaveLength(1)
    expect((await outboxOf(unconfirmed))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    expect(deletesOf(unconfirmedGone)).toHaveLength(0)
    expect((await outboxOf(unconfirmedGone))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    // Only the row confirmed more than 17 minutes ago was purged.
    expect(await outboxOf(old)).toEqual([])
    expect(await outboxOf(young)).toHaveLength(1)
    // The local user Kinde no longer has is deleted, through the outbox.
    expect(await subjectOf(gone.userId)).toBeUndefined()
    expect((await outboxOf(gone.subject))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    expect(await subjectOf(kept.userId)).toBe(kept.subject)
    // One token served every Kinde call.
    expect(kinde.mints).toHaveLength(1)
    // No line names a subject.
    expect(JSON.stringify(lines)).not.toMatch(/kp_/)

    const snapshot = async () => {
      const rows = []
      for (const subject of subjects) rows.push([subject, await outboxOf(subject)])
      return rows
    }
    const before = await snapshot()
    const calls = kinde.calls.length

    expect(await runSweep(env(), captureLog().log)).toBe(true)

    expect(await snapshot()).toEqual(before)
    expect(await subjectOf(kept.userId)).toBe(kept.subject)
    const mine = kinde.calls
      .slice(calls)
      .filter((call) => call.method === 'DELETE' && subjects.has(call.query.id!))
    expect(mine).toEqual([])
  })

  it('leaves a refused delete for the next run, without failing the job', async () => {
    const unconfirmed = await outboxRow(null)
    kinde.onCall(async (call) => (call.method === 'DELETE' ? 'fail' : undefined))
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(true)

    expect(await outboxOf(unconfirmed)).toEqual([{ identity_deleted_at: null }])
    expect(lines).toContainEqual(
      expect.objectContaining({ severity: 'WARNING', message: 'identity delete retry failed' }),
    )
  })

  // In a database of its own: in the shared one, Kinde refuses the deletes of
  // other specs' rows, so a run there can always have a failure to warn of.
  it.skipIf(!isLocal)('warns of no failed delete when Kinde makes them all', async () => {
    const scratch = await createScratchDatabase(ownerUrl!, 'sweep')
    const client = new pg.Client({ connectionString: scratch.url })
    try {
      await runMigrations({ url: scratch.url })
      await client.connect()
      await client.query("insert into users (subject) values ('kp_kept')")
      await client.query(
        "insert into pending_identity_deletions (subject, requested_at) values ('kp_deleted', now())",
      )
      kinde.setUsers(async () => ['kp_kept', 'kp_deleted'])
      kinde.onCall(async () => undefined)
      const url = new URL(sweeperUrl!)
      url.pathname = new URL(scratch.url).pathname
      const { log, lines } = captureLog()

      expect(await runSweep(env({ DATABASE_URL: url.toString() }), log)).toBe(true)

      expect(deletesOf('kp_deleted')).toHaveLength(1)
      const { rows } = await client.query(
        'select identity_deleted_at from pending_identity_deletions',
      )
      expect(rows).toEqual([{ identity_deleted_at: expect.any(Date) }])
      expect(lines.map((line) => line.message)).not.toContain('identity delete retry failed')
    } finally {
      await client.end()
      await scratch.drop()
    }
  })

  it('deletes no user and fails the job when Kinde cannot list its users', async () => {
    const user = await newUser()
    goneFromKinde.add(user.subject)
    kinde.onCall(async (call) => (call.method === 'GET' ? 'fail' : undefined))
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(false)

    expect(await subjectOf(user.userId)).toBe(user.subject)
    expect(lines).toContainEqual(
      expect.objectContaining({
        severity: 'ERROR',
        message: 'kinde users unreadable',
        kind: 'kinde',
      }),
    )
  })

  it('logs neon_usage with both shares, from a call that does not touch the compute', async () => {
    neon.setUsage({ compute_time_seconds: 50 * 3600, data_transfer_bytes: 1_000_000_000 })
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(true)

    expect(neon.calls).toEqual([{ path: '/projects/proj-1', authorization: 'Bearer neon-key' }])
    const usage = lines.filter((line) => line.message === 'neon_usage')
    expect(usage).toEqual([
      expect.objectContaining({ severity: 'INFO', compute_share: 0.5, transfer_share: 0.2 }),
    ])
    expect(usage[0]).not.toHaveProperty('page')
  })

  it.each([
    ['compute', { compute_time_seconds: 80 * 3600, data_transfer_bytes: 0 }],
    ['transfer', { compute_time_seconds: 0, data_transfer_bytes: 4_000_000_000 }],
  ])('pages neon_usage_high at 80%% of %s', async (_, usage) => {
    neon.setUsage(usage)
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(true)

    expect(lines.filter((line) => line.message === 'neon_usage')).toEqual([
      expect.objectContaining({ severity: 'WARNING', page: 'neon_usage_high' }),
    ])
  })

  it('fails the job when Neon does not answer, after the rest of the sweep', async () => {
    const unconfirmed = await outboxRow(null)
    neon.setUsage(500)
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(false)

    expect((await outboxOf(unconfirmed))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    expect(lines).toContainEqual(
      expect.objectContaining({
        severity: 'ERROR',
        message: 'neon usage unreadable',
        kind: 'neon',
      }),
    )
  })

  it('fails the job, after the purge, when the Kinde or Neon config is missing', async () => {
    const unconfirmed = await outboxRow(null)
    const old = await outboxRow(18)
    const { log, lines } = captureLog()

    const ok = await runSweep(env({ KINDE_URL: undefined, NEON_API_KEY: undefined }), log)

    expect(ok).toBe(false)
    expect(kinde.mints).toHaveLength(0)
    expect(neon.calls).toHaveLength(0)
    expect(await outboxOf(unconfirmed)).toEqual([{ identity_deleted_at: null }])
    expect(await outboxOf(old)).toEqual([])
    expect(lines.filter((line) => line.severity === 'ERROR').map((line) => line.message)).toEqual([
      'the Kinde credential is not set; skipping the Kinde steps',
      'the Neon key or project is not set; skipping neon_usage',
    ])
  })

  it('deletes no user that the listing missed but Kinde still holds, or cannot confirm', async () => {
    // Listed, so the listing is this environment's.
    await newUser()
    const missed = await newUser()
    const unchecked = await newUser()
    // The walk leaves both out. Checked one by one, Kinde answers 200 for the
    // first and fails on the second.
    goneFromKinde.add(missed.subject)
    goneFromKinde.add(unchecked.subject)
    kinde.onCall(async (call) => {
      if (call.method === 'DELETE' && !subjects.has(call.query.id!)) return 'fail'
      if (call.path !== '/api/v1/user' || call.method !== 'GET') return undefined
      if (call.query.id === missed.subject) return 'garbage'
      return call.query.id === unchecked.subject ? 'fail' : undefined
    })
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(true)

    expect(await subjectOf(missed.userId)).toBe(missed.subject)
    expect(await subjectOf(unchecked.userId)).toBe(unchecked.subject)
    expect(lines).toContainEqual(
      expect.objectContaining({
        severity: 'WARNING',
        message: 'kinde user check failed',
        total: 1,
      }),
    )
  })

  it('confirms no outbox row that the listing missed until Kinde answers for it', async () => {
    await newUser()
    const missed = await outboxRow(null)
    const unchecked = await outboxRow(null)
    goneFromKinde.add(missed)
    goneFromKinde.add(unchecked)
    // Checked one by one, Kinde still holds the first and fails on the second.
    // It then deletes the first and refuses the second.
    kinde.onCall(async (call) => {
      if (call.path !== '/api/v1/user') return undefined
      if (call.method === 'GET' && call.query.id === missed) return 'garbage'
      return call.query.id === missed ? undefined : 'fail'
    })

    expect(await runSweep(env(), captureLog().log)).toBe(true)

    expect(deletesOf(missed)).toHaveLength(1)
    expect((await outboxOf(missed))[0]!.identity_deleted_at).toBeInstanceOf(Date)
    expect(deletesOf(unchecked)).toHaveLength(1)
    expect(await outboxOf(unchecked)).toEqual([{ identity_deleted_at: null }])
  })

  it.each([
    ['no users at all', []],
    ["only another environment's users", ['kp_other_1', 'kp_other_2', 'kp_other_3']],
  ])('changes nothing, and fails the job, when Kinde lists %s', async (_, listed) => {
    const user = await newUser()
    const unconfirmed = await outboxRow(null)
    kinde.setUsers(async () => listed)
    // No lookup says a user is gone, so a broken guard fails this spec without
    // deleting the users other specs share the database with.
    kinde.onCall(async (call) => (call.path === '/api/v1/user' ? 'fail' : undefined))
    const { log, lines } = captureLog()

    expect(await runSweep(env(), log)).toBe(false)

    expect(kinde.calls.filter((call) => call.path === '/api/v1/user')).toEqual([])
    expect(await subjectOf(user.userId)).toBe(user.subject)
    expect(await outboxOf(unconfirmed)).toEqual([{ identity_deleted_at: null }])
    expect(lines).toContainEqual(
      expect.objectContaining({ severity: 'ERROR', message: 'kinde users unreadable' }),
    )
  })

  it('fails without DATABASE_URL', async () => {
    const { log, lines } = captureLog()
    expect(await runSweep(env({ DATABASE_URL: undefined }), log)).toBe(false)
    expect(lines).toEqual([
      expect.objectContaining({ severity: 'ERROR', message: 'DATABASE_URL is not set' }),
    ])
  })

  it('refuses to run as a role that fails the startup assertion', async () => {
    const { log, lines } = captureLog()

    expect(await runSweep(env({ DATABASE_URL: ownerUrl }), log)).toBe(false)

    expect(kinde.calls).toHaveLength(0)
    expect(lines).toContainEqual(
      expect.objectContaining({
        severity: 'ERROR',
        message: 'startup assertion failed',
        kind: 'role',
      }),
    )
  })

  it('fails the job when the database is unreachable', async () => {
    const { log, lines } = captureLog()

    const ok = await runSweep(env({ DATABASE_URL: 'postgres://sweeper:x@127.0.0.1:1/fmsp' }), log)

    expect(ok).toBe(false)
    expect(lines).toContainEqual(
      expect.objectContaining({ severity: 'ERROR', message: 'sweep failed', kind: 'database' }),
    )
  })

  it('fails the job as app, which cannot call the sweep functions', async () => {
    const { log, lines } = captureLog()

    expect(await runSweep(env({ DATABASE_URL: appUrl }), log)).toBe(false)

    expect(kinde.mints).toHaveLength(0)
    expect(lines).toContainEqual(
      expect.objectContaining({ severity: 'ERROR', message: 'sweep failed', kind: 'database' }),
    )
  })
})
