import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { captureLog } from '../../fixtures/captureLog.ts'
import { startKindeStub, stubConfig, type KindeStub } from '../../fixtures/kindeStub.ts'
import { newSave } from '../../fixtures/saveDocument.ts'
import { GRAPH_TABLES } from '../../fixtures/saveGraph.ts'
import { signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// DELETE /v1/account (ADR 0018 §2–§4), through the full app as a signed-in
// user, with Kinde's Management API stubbed. The data is gone at the commit,
// the answer is 204 whatever Kinde does, and a pre-deletion token gets 401.
//
// It connects as app directly, not through PgBouncer. The deletion cascades
// into snapshots, which the snapshot spec holds locked to prove other routes
// never touch it; through PgBouncer's one server connection, a deletion
// waiting on that lock would stall every other spec's request too.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL

const CONFIRM = { confirm: 'delete-account' }
const EMAIL = 'player@example.com'

describe.skipIf(!appUrl || !ownerUrl)('DELETE /v1/account', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  let kinde: KindeStub
  const subjects: string[] = []

  // A signed-in user holding one save, whose app calls the stub. Pass
  // `kindeConfig: null` for an app with no Kinde config, or another `db`.
  const user = async (
    options: { kindeConfig?: null; db?: Db; log?: ReturnType<typeof captureLog>['log'] } = {},
  ): Promise<SignedIn> => {
    const subject = `kp_${randomUUID()}`
    subjects.push(subject)
    const caller = await signIn(options.db ?? db, issuer, subject, {
      claims: { email: EMAIL },
      ...(options.log === undefined ? {} : { log: options.log }),
      config: options.kindeConfig === null ? {} : { kinde: stubConfig(kinde) },
    })
    const res = await caller.call('/v1/saves', {
      method: 'POST',
      body: { batch_id: randomUUID(), document: newSave() },
    })
    expect(res.status).toBe(201)
    return caller
  }

  const deleteAccount = (caller: SignedIn, body: unknown = CONFIRM) =>
    caller.call('/v1/account', { method: 'DELETE', body })

  const usersWith = async (subject: string) =>
    (await owner.query('select id from users where subject = $1', [subject])).rowCount
  const outboxOf = async (subject: string) =>
    (
      await owner.query<{ identity_deleted_at: Date | null }>(
        'select identity_deleted_at from pending_identity_deletions where subject = $1',
        [subject],
      )
    ).rows
  const rowsOf = async (userId: string) => {
    let total = 0
    for (const table of GRAPH_TABLES) {
      const { rows } = await owner.query<{ n: number }>(
        `select count(*)::int as n from ${table} where user_id = $1`,
        [userId],
      )
      total += rows[0]!.n
    }
    return total
  }
  const countersOf = async (userId: string) =>
    (
      await owner.query<{ n: number }>(
        'select count(*)::int as n from rate_counters where scope_key = $1',
        [userId],
      )
    ).rows[0]!.n

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    issuer = await startTestIssuer()
    kinde = await startKindeStub()
  })

  beforeEach(() => {
    kinde.setApi('ok')
    kinde.setToken('ok')
    kinde.onCall(async () => {})
    kinde.calls.length = 0
  })

  afterAll(async () => {
    await owner.query('delete from users where subject = any($1::text[])', [subjects])
    await owner.query('delete from pending_identity_deletions where subject = any($1::text[])', [
      subjects,
    ])
    await owner.end()
    await db.close()
    await issuer.close()
    await kinde.close()
  })

  it('answers 204 and deletes every row the account held, counters included', async () => {
    const caller = await user()
    const userId = await caller.userId(owner)
    expect(await rowsOf(userId)).toBeGreaterThan(0)
    expect(await countersOf(userId)).toBeGreaterThan(0)

    const res = await deleteAccount(caller)

    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
    expect(await usersWith(caller.subject)).toBe(0)
    expect(await rowsOf(userId)).toBe(0)
    expect(await countersOf(userId)).toBe(0)
  })

  it('deletes the identity at Kinde and records it on the outbox row', async () => {
    const caller = await user()

    await deleteAccount(caller)

    expect(kinde.calls).toEqual([
      expect.objectContaining({
        method: 'DELETE',
        path: '/api/v1/user',
        query: { id: caller.subject },
      }),
    ])
    expect(await outboxOf(caller.subject)).toEqual([{ identity_deleted_at: expect.any(Date) }])
  })

  it('commits the deletion before it calls Kinde', async () => {
    const caller = await user()
    const seen: { users: number | null; outbox: number }[] = []
    kinde.onCall(async () => {
      seen.push({
        users: await usersWith(caller.subject),
        outbox: (await outboxOf(caller.subject)).length,
      })
    })

    await deleteAccount(caller)

    expect(seen).toEqual([{ users: 0, outbox: 1 }])
  })

  it.each([
    ['fails', 'fail'],
    ['times out', 'hang'],
  ] as const)(
    'answers 204 when Kinde %s, and leaves the identity for the sweep',
    async (_, mode) => {
      const caller = await user()
      kinde.setApi(mode)

      const res = await deleteAccount(caller)

      expect(res.status).toBe(204)
      expect(await usersWith(caller.subject)).toBe(0)
      expect(await outboxOf(caller.subject)).toEqual([{ identity_deleted_at: null }])
    },
  )

  it('answers 204 with no Kinde config, and leaves the identity for the sweep', async () => {
    const caller = await user({ kindeConfig: null })

    const res = await deleteAccount(caller)

    expect(res.status).toBe(204)
    expect(kinde.calls).toEqual([])
    expect(await outboxOf(caller.subject)).toEqual([{ identity_deleted_at: null }])
  })

  it('answers 204 when the Kinde delete cannot be recorded', async () => {
    const failingRecord: Db = {
      ...db,
      withAnonymous: () => Promise.reject(new Error('connection lost')),
    }
    const { log, lines } = captureLog()
    const caller = await user({ db: failingRecord, log })

    const res = await deleteAccount(caller)

    expect(res.status).toBe(204)
    expect(await outboxOf(caller.subject)).toEqual([{ identity_deleted_at: null }])
    expect(lines).toContainEqual(expect.objectContaining({ severity: 'ERROR', kind: 'outbox' }))
  })

  it('answers 204 without calling Kinde when the account is already gone', async () => {
    // resolve_user passed, then another request deleted the account before
    // this one's transaction began.
    const gone: Db = {
      ...db,
      resolveUser: async () => ({ kind: 'user', userId: randomUUID(), refusal: undefined }),
    }
    const caller = await signIn(gone, issuer, `kp_${randomUUID()}`, {
      config: { kinde: stubConfig(kinde) },
    })

    const res = await deleteAccount(caller)

    expect(res.status).toBe(204)
    expect(kinde.calls).toEqual([])
  })

  it.each([
    ['no body', undefined],
    ['a body that is not JSON', '{"confirm":'],
    ['an empty object', {}],
    ['the wrong word', { confirm: 'yes' }],
    ['the word alone', 'delete-account'],
    ['null', 'null'],
    ['an array', [CONFIRM]],
  ])('refuses %s with 422 malformed and deletes nothing', async (_, body) => {
    const caller = await user()

    const res = await caller.call('/v1/account', {
      method: 'DELETE',
      ...(body === undefined ? {} : { body }),
    })

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({
      error: { kind: 'malformed', message: 'the body must be {"confirm": "delete-account"}' },
    })
    expect(await usersWith(caller.subject)).toBe(1)
    expect(kinde.calls).toEqual([])
  })

  describe('a token issued before the deletion', () => {
    it.each([
      ['a read', '/v1/saves', 'GET'],
      ['a retried delete', '/v1/account', 'DELETE'],
    ])('gets 401 for %s, and recreates no account', async (_, path, method) => {
      const caller = await user()
      expect((await deleteAccount(caller)).status).toBe(204)

      const res = await caller.call(path, {
        method,
        ...(method === 'DELETE' ? { body: CONFIRM } : {}),
      })

      expect(res.status).toBe(401)
      expect(await usersWith(caller.subject)).toBe(0)
    })

    it('still gets 401 while Kinde has not confirmed the delete', async () => {
      const caller = await user()
      kinde.setApi('fail')
      await deleteAccount(caller)

      expect((await caller.call('/v1/saves')).status).toBe(401)
      expect(await usersWith(caller.subject)).toBe(0)
    })
  })

  it('logs no subject and no email, whatever Kinde does', async () => {
    const { log, lines } = captureLog()
    const subjectsSeen: string[] = []
    for (const mode of ['ok', 'fail', 'hang'] as const) {
      kinde.setApi(mode)
      const caller = await user({ log })
      subjectsSeen.push(caller.subject)
      expect((await deleteAccount(caller)).status).toBe(204)
      expect((await caller.call('/v1/saves')).status).toBe(401)
    }

    expect(lines.length).toBeGreaterThan(0)
    expect(lines).toContainEqual(expect.objectContaining({ severity: 'WARNING', kind: 'kinde' }))
    const logged = JSON.stringify(lines)
    for (const subject of subjectsSeen) expect(logged).not.toContain(subject)
    expect(logged).not.toContain(EMAIL)
    expect(logged).not.toContain('delete-account')
  })
})

// POST /v1/account/password-change (ADR 0019 §2): no body, a Kinde PATCH that
// sets is_password_reset_requested, and 204. Kinde failing fails the request
// with the ordinary transient 503, and nothing local changes.
describe.skipIf(!appUrl || !ownerUrl)('POST /v1/account/password-change', () => {
  let db: Db
  let issuer: TestIssuer
  let kinde: KindeStub
  const subjects: string[] = []
  let owner: pg.Client

  const user = async (
    options: { kindeConfig?: null; log?: ReturnType<typeof captureLog>['log'] } = {},
  ): Promise<SignedIn> => {
    const caller = await signIn(db, issuer, undefined, {
      claims: { email: EMAIL },
      ...(options.log === undefined ? {} : { log: options.log }),
      config: options.kindeConfig === null ? {} : { kinde: stubConfig(kinde) },
    })
    subjects.push(caller.subject)
    return caller
  }

  const changePassword = (caller: SignedIn) =>
    caller.call('/v1/account/password-change', { method: 'POST' })

  const unavailable = {
    error: { kind: 'unavailable', message: 'identity provider unavailable' },
  }

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    issuer = await startTestIssuer()
    kinde = await startKindeStub()
  })

  beforeEach(() => {
    kinde.setApi('ok')
    kinde.setToken('ok')
    kinde.calls.length = 0
  })

  afterAll(async () => {
    await owner.query('delete from users where subject = any($1::text[])', [subjects])
    await owner.end()
    await db.close()
    await issuer.close()
    await kinde.close()
  })

  it('asks Kinde to reset the caller’s password and answers 204', async () => {
    const caller = await user()

    const res = await changePassword(caller)

    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
    expect(kinde.calls).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        path: '/api/v1/user',
        query: { id: caller.subject },
      }),
    ])
    expect(JSON.parse(kinde.calls[0]!.body)).toEqual({ is_password_reset_requested: true })
  })

  it.each(['fail', 'hang'] as const)(
    'answers 503 when Kinde’s call does not succeed (%s), and the caller stays signed in',
    async (mode) => {
      const caller = await user()
      kinde.setApi(mode)

      const res = await changePassword(caller)

      expect(res.status).toBe(503)
      expect(await res.json()).toEqual(unavailable)
      expect((await caller.call('/v1/saves')).status).toBe(200)
    },
  )

  it('answers 503 when the token mint fails, and calls nothing', async () => {
    const caller = await user()
    kinde.setToken('fail')

    expect((await changePassword(caller)).status).toBe(503)
    expect(kinde.calls).toEqual([])
  })

  it('answers 503 with no Kinde config', async () => {
    const caller = await user({ kindeConfig: null })

    const res = await changePassword(caller)

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual(unavailable)
  })

  it('logs no subject and no email, whatever Kinde does', async () => {
    const { log, lines } = captureLog()
    const subjectsSeen: string[] = []
    for (const mode of ['ok', 'fail', 'hang'] as const) {
      kinde.setApi(mode)
      const caller = await user({ log })
      subjectsSeen.push(caller.subject)
      await changePassword(caller)
    }

    expect(lines).toContainEqual(expect.objectContaining({ severity: 'WARNING', kind: 'kinde' }))
    const logged = JSON.stringify(lines)
    for (const subject of subjectsSeen) expect(logged).not.toContain(subject)
    expect(logged).not.toContain(EMAIL)
  })
})
