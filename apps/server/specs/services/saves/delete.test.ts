import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { deleteSaveConflictSchema, type SaveSummary } from '@thoross/fm-squad-planner-shared'
import { createDb, type Db } from '@/db/client.ts'
import { fullSave, newSave } from '../../fixtures/saveDocument.ts'
import { GRAPH_TABLES } from '../../fixtures/saveGraph.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// DELETE /v1/saves/{id} (deleteSave), through the full app as a signed-in
// user. The delete is conditional on the caller's revision, so a device
// showing an old copy cannot delete work done since elsewhere (ADR 0009 §5).
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

// The tables a save's rows live in. applied_batches is keyed by the user, not
// the save, and outlives it so a replayed key still answers.
const SAVE_TABLES = GRAPH_TABLES.filter((t) => t !== 'applied_batches')

describe.skipIf(!appUrl || !ownerUrl)('DELETE /v1/saves/{id}', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const user = async (): Promise<SignedIn> => {
    const signedIn = await signIn(db, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  const createdSaveId = async (caller: SignedIn, doc = newSave()) => {
    const res = await caller.call('/v1/saves', {
      method: 'POST',
      body: { batch_id: randomUUID(), document: doc },
    })
    expect(res.status).toBe(201)
    return doc.save.id
  }

  const deleteWith = (caller: SignedIn, saveId: string, ifMatch?: string) =>
    caller.call(`/v1/saves/${saveId}`, {
      method: 'DELETE',
      headers: ifMatch === undefined ? {} : { 'If-Match': ifMatch },
    })

  // How many rows each save table holds for the save, read as the owner. The
  // tables below a club reach the save through it.
  const BY_SAVE_ID: readonly string[] = ['clubs', 'save_revisions', 'active_saves', 'snapshots']
  const rowsOf = async (saveId: string): Promise<Record<string, number>> => {
    const counts: Record<string, number> = {}
    for (const table of SAVE_TABLES) {
      const sql =
        table === 'saves'
          ? 'select count(*)::int as n from saves where id = $1'
          : BY_SAVE_ID.includes(table)
            ? `select count(*)::int as n from ${table} where save_id = $1`
            : `select count(*)::int as n from ${table} t
                 join clubs c on c.id = t.club_id where c.save_id = $1`
      const { rows } = await owner.query<{ n: number }>(sql, [saveId])
      counts[table] = rows[0]!.n
    }
    return counts
  }

  const withSnapshot = async (caller: SignedIn, saveId: string) => {
    await owner.query(
      `insert into snapshots (save_id, user_id, record) values ($1, $2, '{}'::jsonb)`,
      [saveId, await caller.userId(owner)],
    )
  }

  const setActive = async (caller: SignedIn, saveId: string) => {
    const res = await caller.call('/v1/active-save', { method: 'PUT', body: { save_id: saveId } })
    expect(res.status).toBe(204)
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

  it('deletes the whole graph on a matching If-Match and answers 204', async () => {
    const caller = await user()
    const saveId = await createdSaveId(caller, fullSave())
    await withSnapshot(caller, saveId)
    await setActive(caller, saveId)
    const before = await rowsOf(saveId)
    expect(Object.values(before).every((n) => n > 0)).toBe(true)

    const res = await deleteWith(caller, saveId, '"0"')

    expect(res.status).toBe(204)
    expect(await res.text()).toBe('')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(Object.values(await rowsOf(saveId)).every((n) => n === 0)).toBe(true)
  })

  it('accepts a weak tag and a list holding the current tag', async () => {
    const caller = await user()
    const weak = await createdSaveId(caller)
    const listed = await createdSaveId(caller)

    expect((await deleteWith(caller, weak, 'W/"0"')).status).toBe(204)
    expect((await deleteWith(caller, listed, '"4", "0"')).status).toBe(204)
  })

  it('refuses a moved revision with 409 and the current revision, deleting nothing', async () => {
    const caller = await user()
    const saveId = await createdSaveId(caller, fullSave())
    await owner.query('update save_revisions set revision = 3 where save_id = $1', [saveId])
    const before = await rowsOf(saveId)

    const res = await deleteWith(caller, saveId, '"0"')

    expect(res.status).toBe(409)
    expect(res.headers.get('etag')).toBe('"3"')
    const body: unknown = await res.json()
    expect(body).toEqual({ outcome: 'conflict', revision: 3 })
    expect(deleteSaveConflictSchema.parse(body)).toEqual(body)
    expect(await rowsOf(saveId)).toEqual(before)

    // A second confirm with the fresh revision deletes it.
    expect((await deleteWith(caller, saveId, '"3"')).status).toBe(204)
  })

  it.each([
    ['no If-Match', undefined],
    ['the wildcard', '*'],
    ['an unparseable tag', 'zero'],
  ])('refuses %s with 428, deleting nothing', async (_, header) => {
    const caller = await user()
    const saveId = await createdSaveId(caller)

    const res = await deleteWith(caller, saveId, header)

    expect(res.status).toBe(428)
    expect(await res.json()).toEqual({
      error: { kind: 'precondition_required', message: expect.any(String) as string },
    })
    expect((await rowsOf(saveId)).saves).toBe(1)
  })

  it("answers a missing save and another user's save with the same 404, deleting nothing", async () => {
    const alice = await user()
    const bob = await user()
    const saveId = await createdSaveId(alice)

    const answers = await Promise.all(
      [
        () => deleteWith(bob, saveId, '"0"'),
        () => deleteWith(bob, randomUUID(), '"0"'),
        () => deleteWith(bob, 'not-a-uuid', '"0"'),
      ].map(async (send) => {
        const res = await send()
        return { status: res.status, body: await res.text() }
      }),
    )

    expect(answers[0]).toEqual({
      status: 404,
      body: JSON.stringify({ error: { kind: 'not_found', message: 'save not found' } }),
    })
    expect(answers.every((a) => JSON.stringify(a) === JSON.stringify(answers[0]))).toBe(true)
    expect((await rowsOf(saveId)).saves).toBe(1)
  })

  it('leaves no active save after deleting the active one', async () => {
    const caller = await user()
    const kept = await createdSaveId(caller)
    const active = await createdSaveId(caller)
    await setActive(caller, active)

    expect((await deleteWith(caller, active, '"0"')).status).toBe(204)

    const { rows } = await owner.query('select 1 from active_saves where user_id = $1', [
      await caller.userId(owner),
    ])
    expect(rows).toHaveLength(0)
    const list = (await (await caller.call('/v1/saves')).json()) as SaveSummary[]
    expect(list).toEqual([expect.objectContaining({ id: kept, is_active: false })])
  })

  it('answers a retried delete after success with a harmless 404', async () => {
    const caller = await user()
    const saveId = await createdSaveId(caller)

    const first = await deleteWith(caller, saveId, '"0"')
    const retry = await deleteWith(caller, saveId, '"0"')

    expect(first.status).toBe(204)
    expect(retry.status).toBe(404)
    expect(await retry.json()).toEqual({ error: { kind: 'not_found', message: 'save not found' } })
  })
})
