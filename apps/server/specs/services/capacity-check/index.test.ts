import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { STORAGE_CAP } from '@/limits.ts'
import { measureAccount } from '@/services/saves/capacity.ts'
import { fullSave, newSave } from '../../fixtures/saveDocument.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// POST /v1/capacity-check {bytes} (ADR 0022 §3): whether a save of `bytes`
// would fit, answered by the server's own measure. Advisory: createSave
// enforces the cap itself.
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl)('POST /v1/capacity-check', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const user = async (): Promise<SignedIn> => {
    const signedIn = await signIn(db, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  const check = (caller: SignedIn, body: unknown) =>
    caller.call('/v1/capacity-check', { method: 'POST', body })

  const create = async (caller: SignedIn, document: unknown) => {
    const res = await caller.call('/v1/saves', {
      method: 'POST',
      body: { batch_id: randomUUID(), document },
    })
    expect(res.status).toBe(201)
  }

  const measure = async (caller: SignedIn) =>
    db.withUser(await caller.userId(owner), (tx) => measureAccount(tx))

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    issuer = await startTestIssuer()
  })

  afterAll(async () => {
    await deleteSubjects(owner, subjects)
    await owner.end()
    await db.close()
    await issuer.close()
  })

  it('answers 204 for a save that fits an empty account', async () => {
    const caller = await user()

    const res = await check(caller, { bytes: 100_000 })

    expect(res.status).toBe(204)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('answers 204 for a save that brings the account exactly to 10 MiB', async () => {
    const caller = await user()
    await create(caller, fullSave())

    const res = await check(caller, { bytes: STORAGE_CAP.bytes - (await measure(caller)) })

    expect(res.status).toBe(204)
  })

  it('answers 507 bytes when the measured total plus bytes exceeds 10 MiB', async () => {
    const caller = await user()
    await create(caller, fullSave())

    const res = await check(caller, { bytes: STORAGE_CAP.bytes - (await measure(caller)) + 1 })

    expect(res.status).toBe(507)
    expect(await res.json()).toEqual({
      error: { kind: 'full', reason: 'bytes', message: expect.any(String) },
    })
  })

  it('answers 507 save_count at 3 saves, whatever the bytes', async () => {
    const caller = await user()
    for (let i = 0; i < STORAGE_CAP.saves; i++) await create(caller, newSave())

    const res = await check(caller, { bytes: 0 })

    expect(res.status).toBe(507)
    expect(await res.json()).toEqual({
      error: { kind: 'full', reason: 'save_count', message: expect.any(String) },
    })
  })

  it('takes no account lock, so it answers while a write holds one', async () => {
    const caller = await user()
    await caller.call('/v1/saves')
    const locker = new pg.Client({ connectionString: ownerUrl })
    await locker.connect()
    try {
      await locker.query('begin')
      await locker.query('select 1 from users where id = $1 for update', [
        await caller.userId(owner),
      ])

      expect((await check(caller, { bytes: 1 })).status).toBe(204)
    } finally {
      await locker.query('rollback')
      await locker.end()
    }
  })

  it.each([
    ['no body', undefined],
    ['a body that is not JSON', '{'],
    ['no bytes', {}],
    ['negative bytes', { bytes: -1 }],
    ['fractional bytes', { bytes: 1.5 }],
    ['bytes as a string', { bytes: '100' }],
  ])('answers %s with 422 malformed', async (_, body) => {
    const caller = await user()

    const res = await check(caller, body)

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: { kind: 'malformed', message: expect.any(String) } })
  })
})
