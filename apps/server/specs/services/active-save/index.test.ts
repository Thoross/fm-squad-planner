import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import type { LoadedSave, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { createDb, type Db } from '@/db/client.ts'
import { newSave } from '../../fixtures/saveDocument.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// PUT /v1/active-save (setActiveSave): unconditional, idempotent, and it moves
// no save's version or revision (ADR 0009 §4).
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl)('PUT /v1/active-save', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const user = async (): Promise<SignedIn> => {
    const signedIn = await signIn(db, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  const created = async (caller: SignedIn): Promise<SaveBundle> => {
    const doc = newSave()
    const res = await caller.call('/v1/saves', {
      method: 'POST',
      body: { batch_id: randomUUID(), document: doc },
    })
    expect(res.status).toBe(201)
    return doc
  }

  const setActive = (caller: SignedIn, saveId: unknown) =>
    caller.call('/v1/active-save', { method: 'PUT', body: { save_id: saveId } })

  const active = async (caller: SignedIn) => {
    const res = await caller.call('/v1/saves')
    return ((await res.json()) as { id: string; is_active: boolean }[])
      .filter((s) => s.is_active)
      .map((s) => s.id)
  }

  const loaded = async (caller: SignedIn, saveId: string) => {
    const res = await caller.call(`/v1/saves/${saveId}`)
    return (await res.json()) as LoadedSave
  }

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

  it('sets the active save with 204, and a switch leaves exactly one active', async () => {
    const caller = await user()
    const first = await created(caller)
    const second = await created(caller)

    const set = await setActive(caller, first.save.id)
    expect(set.status).toBe(204)
    expect(set.headers.get('cache-control')).toBe('no-store')
    expect(await set.text()).toBe('')
    expect(await active(caller)).toEqual([first.save.id])

    expect((await setActive(caller, second.save.id)).status).toBe(204)
    expect(await active(caller)).toEqual([second.save.id])
  })

  it('is idempotent and moves no save version or revision', async () => {
    const caller = await user()
    const first = await created(caller)
    const second = await created(caller)
    const before = [await loaded(caller, first.save.id), await loaded(caller, second.save.id)]

    for (const id of [first.save.id, second.save.id, second.save.id, first.save.id]) {
      expect((await setActive(caller, id)).status).toBe(204)
    }

    const after = [await loaded(caller, first.save.id), await loaded(caller, second.save.id)]
    expect(after.map((s) => [s.revision, s.document.save.version])).toEqual(
      before.map((s) => [s.revision, s.document.save.version]),
    )
    expect(after.map((s) => [s.revision, s.document.save.version])).toEqual([
      [0, 1],
      [0, 1],
    ])
  })

  it("answers another user's save and a missing save with the same 404, and changes nothing", async () => {
    const alice = await user()
    const bob = await user()
    const alices = await created(alice)
    const bobs = await created(bob)
    await setActive(bob, bobs.save.id)

    const foreign = await setActive(bob, alices.save.id)
    const missing = await setActive(bob, randomUUID())

    expect(foreign.status).toBe(404)
    const body = await foreign.text()
    expect(body).toBe(JSON.stringify({ error: { kind: 'not_found', message: 'save not found' } }))
    expect(missing.status).toBe(404)
    expect(await missing.text()).toBe(body)
    expect(await active(bob)).toEqual([bobs.save.id])
    expect(await active(alice)).toEqual([])
  })

  it('answers an unexpected database error with a 500', async () => {
    const failing: Db = { ...db, withUser: () => Promise.reject(new Error('disk full')) }
    const caller = await signIn(failing, issuer)
    subjects.push(caller.subject)

    const res = await setActive(caller, randomUUID())

    expect(res.status).toBe(500)
  })

  it.each([
    ['a save_id that is not a UUID', { save_id: 'nope' }],
    ['a missing save_id', {}],
    ['a body that is not JSON', '{'],
  ])('refuses %s with 422 malformed', async (_, body) => {
    const caller = await user()

    const res = await caller.call('/v1/active-save', { method: 'PUT', body })

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: { kind: 'malformed', message: expect.any(String) } })
  })
})
