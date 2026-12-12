import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { validateSave, type BatchResult, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { createDb, type Db } from '@/db/client.ts'
import { fullSave, newSave } from '../../fixtures/saveDocument.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// POST /v1/saves (createSave), through the full app as a signed-in user
// (ADR 0006, ADR 0009 §2 and §7, ADR 0010 §1 and §7).
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl)('POST /v1/saves', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const user = async (): Promise<SignedIn> => {
    const signedIn = await signIn(db, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  const create = (caller: SignedIn, document: unknown, batchId: string = randomUUID()) =>
    caller.call('/v1/saves', { method: 'POST', body: { batch_id: batchId, document } })

  const countSaves = async (saveId: string) => {
    const { rows } = await owner.query('select 1 from saves where id = $1', [saveId])
    return rows.length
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

  it('creates the whole save and answers 201 with every row at version 1 and revision 0', async () => {
    const caller = await user()
    const doc = fullSave()
    const batchId = randomUUID()

    const res = await create(caller, doc, batchId)

    expect(res.status).toBe(201)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = (await res.json()) as BatchResult
    expect(body).toMatchObject({ outcome: 'applied', batch_id: batchId, revision: 0 })
    if (body.outcome !== 'applied') return
    expect(body.versions).toHaveLength(23)
    expect(body.versions.every((v) => v.version === 1)).toBe(true)
    expect(body.versions).toContainEqual({ entity: 'save', id: doc.save.id, version: 1 })

    const userId = await caller.userId(owner)
    const revision = await owner.query(
      'select revision, user_id from save_revisions where save_id = $1',
      [doc.save.id],
    )
    expect(revision.rows).toEqual([{ revision: '0', user_id: userId }])
    const positions = await owner.query('select 1 from player_positions where user_id = $1', [
      userId,
    ])
    expect(positions.rows).toHaveLength(5)
    const stored = await owner.query(
      'select response, octet_length(request_hash) as bytes from applied_batches where user_id = $1 and batch_id = $2',
      [userId, batchId],
    )
    expect(stored.rows).toEqual([{ response: body, bytes: 32 }])
  })

  it('does not set the active save', async () => {
    const caller = await user()
    await create(caller, newSave())

    const list = await caller.call('/v1/saves')
    expect(((await list.json()) as { is_active: boolean }[]).map((s) => s.is_active)).toEqual([
      false,
    ])
  })

  it('replays a repeated batch_id with the same body, with its original status', async () => {
    const caller = await user()
    const doc = newSave()
    const batchId = randomUUID()

    const first = await create(caller, doc, batchId)
    const retry = await create(caller, doc, batchId)

    expect(retry.status).toBe(201)
    expect(await retry.json()).toEqual(await first.json())
    expect(await countSaves(doc.save.id)).toBe(1)
  })

  it('replays one answer to two concurrent requests under one key', async () => {
    const caller = await user()
    const doc = newSave()
    const batchId = randomUUID()

    const [a, b] = await Promise.all([create(caller, doc, batchId), create(caller, doc, batchId)])

    expect([a.status, b.status]).toEqual([201, 201])
    expect(await a.json()).toEqual(await b.json())
    expect(await countSaves(doc.save.id)).toBe(1)
  })

  it('refuses a repeated batch_id with a different body as key_reused, writing nothing', async () => {
    const caller = await user()
    const batchId = randomUUID()
    const doc = newSave()
    await create(caller, doc, batchId)
    const other = newSave()

    const res = await create(caller, other, batchId)

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: { kind: 'key_reused', message: expect.any(String) } })
    expect(await countSaves(other.save.id)).toBe(0)
  })

  it('refuses a key_reused edit of the same save, so a retry can never replay over new work', async () => {
    const caller = await user()
    const batchId = randomUUID()
    const doc = newSave()
    await create(caller, doc, batchId)
    const edited: SaveBundle = { ...doc, save: { ...doc.save, manager_name: 'Edited Offline' } }

    const res = await create(caller, edited, batchId)

    expect(res.status).toBe(422)
    expect(((await res.json()) as { error: { kind: string } }).error.kind).toBe('key_reused')
  })

  it('answers key_reused to a reused key even when the new body fails validation', async () => {
    const caller = await user()
    const batchId = randomUUID()
    await create(caller, newSave(), batchId)
    const broken = newSave()
    const invalid = { ...broken, players: [{ ...broken.players[0], current_ability_stars: 9 }] }

    const res = await create(caller, invalid, batchId)

    expect(res.status).toBe(422)
    expect(((await res.json()) as { error: { kind: string } }).error.kind).toBe('key_reused')
  })

  it('keeps no claim on a key whose body fails validation, so a fixed retry lands', async () => {
    const caller = await user()
    const batchId = randomUUID()
    const doc = newSave()
    const invalid = { ...doc, players: [{ ...doc.players[0], current_ability_stars: 9 }] }

    expect((await create(caller, invalid, batchId)).status).toBe(422)
    const fixed = await create(caller, doc, batchId)

    expect(fixed.status).toBe(201)
  })

  it('hashes the body as sent, so a retry with its keys reordered replays', async () => {
    const caller = await user()
    const doc = newSave()
    const batchId = randomUUID()
    const first = await create(caller, doc, batchId)
    const reordered = Object.fromEntries(Object.entries(doc).reverse())

    const retry = await caller.call('/v1/saves', {
      method: 'POST',
      body: { document: reordered, batch_id: batchId },
    })

    expect(retry.status).toBe(201)
    expect(await retry.json()).toEqual(await first.json())
  })

  it('answers 409 with the save row alone tagged stale when the save already landed', async () => {
    const caller = await user()
    const doc = newSave()
    await create(caller, doc)
    const batchId = randomUUID()

    const res = await create(caller, doc, batchId)

    expect(res.status).toBe(409)
    const body = (await res.json()) as BatchResult
    expect(body).toMatchObject({ outcome: 'conflict', batch_id: batchId, revision: 0 })
    if (body.outcome !== 'conflict') return
    // ADR 0010 §3, and the client's conformance suite: the save root alone.
    expect(body.rows).toEqual([
      {
        reason: 'stale',
        entity: 'save',
        id: doc.save.id,
        current: expect.objectContaining({ id: doc.save.id, version: 1 }),
      },
    ])
    const stored = await owner.query('select 1 from applied_batches where batch_id = $1', [batchId])
    expect(stored.rows).toEqual([])
  })

  it('answers 409 once a purged key is retried, which the client reads as already landed', async () => {
    const caller = await user()
    const doc = newSave()
    const batchId = randomUUID()
    await create(caller, doc, batchId)
    await owner.query(
      "update applied_batches set created_at = now() - interval '25 hours' where batch_id = $1",
      [batchId],
    )

    // The batch purges the caller's expired keys, the retry's own included, so
    // nothing is replayed: the create meets its own rows.
    const res = await create(caller, doc, batchId)

    expect(res.status).toBe(409)
  })

  it("purges the caller's keys older than 24 hours in the next applied batch", async () => {
    const caller = await user()
    const oldKey = randomUUID()
    const freshKey = randomUUID()
    await create(caller, newSave(), oldKey)
    await create(caller, newSave(), freshKey)
    await owner.query(
      "update applied_batches set created_at = now() - interval '25 hours' where batch_id = $1",
      [oldKey],
    )

    await create(caller, newSave())

    const userId = await caller.userId(owner)
    const { rows } = await owner.query<{ batch_id: string }>(
      'select batch_id from applied_batches where user_id = $1 and batch_id = any($2::uuid[])',
      [userId, [oldKey, freshKey]],
    )
    expect(rows).toEqual([{ batch_id: freshKey }])
  })

  it("answers 409 for a new save that reuses the caller's own player ids, at revision 0", async () => {
    const caller = await user()
    const first = newSave()
    await create(caller, first)
    const second = newSave()
    const reused: SaveBundle = {
      ...second,
      players: first.players.map((p) => ({ ...p, club_id: second.clubs[0]!.id })),
    }

    const res = await create(caller, reused)

    expect(res.status).toBe(409)
    const body = (await res.json()) as BatchResult
    expect(body).toMatchObject({ outcome: 'conflict', revision: 0 })
    if (body.outcome !== 'conflict') return
    expect(body.rows.map((row) => [row.reason, row.entity, row.id]).sort()).toEqual(
      first.players.map((p) => ['stale', 'player', p.id]).sort(),
    )
    expect(await countSaves(second.save.id)).toBe(0)
  })

  it('refuses ids held by another user with an opaque 422, revealing nothing of their rows', async () => {
    const alice = await user()
    const bob = await user()
    const doc = newSave()
    await create(alice, doc)
    const aliceId = await alice.userId(owner)

    const res = await create(bob, { ...doc, save: { ...doc.save, manager_name: 'Not Alice' } })

    expect(res.status).toBe(422)
    const text = await res.text()
    expect(text).not.toContain('Test Manager')
    expect(text).not.toContain(aliceId)
    const body = JSON.parse(text) as BatchResult
    expect(body.outcome).toBe('invalid')
    const saves = await owner.query('select user_id, manager_name from saves where id = $1', [
      doc.save.id,
    ])
    expect(saves.rows).toEqual([{ user_id: aliceId, manager_name: 'Test Manager' }])
    const bobId = await bob.userId(owner)
    const bobRows = await owner.query('select 1 from applied_batches where user_id = $1', [bobId])
    expect(bobRows.rows).toEqual([])
  })

  it('answers an unexpected database error with a 500 and keeps nothing', async () => {
    // A Db whose player insert fails as no refusal does: not a key, not a
    // primary key. The transaction rolls back, the key's claim with it.
    const failing: Db = {
      ...db,
      withUser: (userId, fn) =>
        db.withUser(userId, (tx) =>
          fn({
            query: (text, params) =>
              text.includes('insert into players')
                ? Promise.reject(new Error('disk full'))
                : tx.query(text, params),
          }),
        ),
    }
    const caller = await signIn(failing, issuer)
    subjects.push(caller.subject)
    const doc = newSave()
    const batchId = randomUUID()

    const res = await create(caller, doc, batchId)

    expect(res.status).toBe(500)
    expect(await countSaves(doc.save.id)).toBe(0)
    const stored = await owner.query('select 1 from applied_batches where batch_id = $1', [batchId])
    expect(stored.rows).toEqual([])
  })

  it('refuses a new save whose child ids another user holds with the same opaque 422', async () => {
    const alice = await user()
    const bob = await user()
    const alices = newSave()
    await create(alice, alices)
    const bobs = newSave()
    const taken: SaveBundle = {
      ...bobs,
      players: [{ ...alices.players[0]!, club_id: bobs.clubs[0]!.id }],
    }

    const res = await create(bob, taken)

    expect(res.status).toBe(422)
    const body = (await res.json()) as BatchResult
    expect(body).toMatchObject({ outcome: 'invalid', rejections: [{ entity: 'batch', id: null }] })
    expect(await countSaves(bobs.save.id)).toBe(0)
    const player = await owner.query('select name from players where id = $1', [
      alices.players[0]!.id,
    ])
    expect(player.rows).toEqual([{ name: 'Alan Able' }])
  })

  it("answers a Group A failure with 422 and the shared package's rejection list", async () => {
    const caller = await user()
    const doc = newSave()
    const broken = { ...doc, players: [{ ...doc.players[0], current_ability_stars: 9 }] }
    const batchId = randomUUID()
    const expected = validateSave(broken)
    expect(expected.ok).toBe(false)

    const res = await create(caller, broken, batchId)

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({
      outcome: 'invalid',
      batch_id: batchId,
      rejections: expected.rejections,
    })
    expect(await countSaves(doc.save.id)).toBe(0)
  })

  it.each([
    ['a body that is not JSON', '{'],
    ['a body that is not an object', '[]'],
    ['a missing batch_id', { document: {} }],
    ['a batch_id that is not a UUID', { batch_id: 'nope', document: {} }],
  ])('refuses %s with 422 malformed', async (_, body) => {
    const caller = await user()

    const res = await caller.call('/v1/saves', { method: 'POST', body })

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: { kind: 'malformed', message: expect.any(String) } })
  })
})
