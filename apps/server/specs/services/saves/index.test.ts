import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import {
  loadedSaveSchema,
  saveSummarySchema,
  type LoadedSave,
  type SaveBundle,
  type SaveSummary,
} from '@thoross/fm-squad-planner-shared'
import { createDb, type Db } from '@/db/client.ts'
import { fullSave, newSave, SET_BY_THE_STORE } from '../../fixtures/saveDocument.ts'
import { apiHeaders, appWithIssuer } from '../../fixtures/authedApp.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// The save routes' reads, through the full app as a signed-in user: GET
// /v1/saves (listSaves), and GET and HEAD /v1/saves/{id} (loadSave,
// isCurrent) (ADR 0009 §1, §2 and §4). createSave has its own spec,
// create.test.ts, beside create.ts.
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

// A loaded document without the columns the store sets, so it compares with
// the one that was sent.
const asSent = (document: LoadedSave['document']): SaveBundle =>
  JSON.parse(JSON.stringify(document), (key, value: unknown) =>
    SET_BY_THE_STORE.has(key) ? undefined : value,
  ) as SaveBundle

// Rows in a fixed order, since the store does not keep the client's.
const sorted = (bundle: SaveBundle): SaveBundle => {
  const byKey = (a: object, b: object) => JSON.stringify(a).localeCompare(JSON.stringify(b))
  return Object.fromEntries(
    Object.entries(bundle).map(([key, value]) => [
      key,
      Array.isArray(value) ? [...(value as object[])].sort(byKey) : value,
    ]),
  ) as SaveBundle
}

describe.skipIf(!appUrl || !ownerUrl)('the save routes: listSaves, loadSave and isCurrent', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []
  // Every statement the app runs inside withUser, for the checks that must not load.
  const statements: string[] = []

  const user = async (): Promise<SignedIn> => {
    const recording: Db = {
      ...db,
      withUser: (userId, fn) =>
        db.withUser(userId, (tx) =>
          fn({
            query: (text, params) => {
              statements.push(text)
              return tx.query(text, params)
            },
          }),
        ),
    }
    const signedIn = await signIn(recording, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  const created = async (caller: SignedIn, doc: SaveBundle = newSave()) => {
    const res = await caller.call('/v1/saves', {
      method: 'POST',
      body: { batch_id: randomUUID(), document: doc },
    })
    expect(res.status).toBe(201)
    return doc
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

  it('loads the whole save as one LoadedSave, with its revision as the ETag', async () => {
    const caller = await user()
    const doc = await created(caller, fullSave())

    const res = await caller.call(`/v1/saves/${doc.save.id}`)

    expect(res.status).toBe(200)
    expect(res.headers.get('etag')).toBe('"0"')
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body: unknown = await res.json()
    const loaded = loadedSaveSchema.parse(body)
    expect(body).toEqual(loaded)
    expect(loaded.revision).toBe(0)
    expect(sorted(asSent(loaded.document))).toEqual(sorted(doc))
    expect(loaded.document.save.version).toBe(1)
    expect(loaded.document.players.every((p) => p.version === 1 && p.created_at)).toBe(true)
  })

  it('answers 304 to a current If-None-Match without loading the save', async () => {
    const caller = await user()
    const doc = await created(caller)
    statements.length = 0

    const res = await caller.call(`/v1/saves/${doc.save.id}`, {
      headers: { 'If-None-Match': '"0"' },
    })

    expect(res.status).toBe(304)
    expect(res.headers.get('etag')).toBe('"0"')
    expect(await res.text()).toBe('')
    expect(statements).toHaveLength(1)
    expect(statements[0]).toContain('save_revisions')
  })

  it.each([
    ['a weak tag', 'W/"0"'],
    ['a list holding the tag', '"7", "0"'],
    ['the wildcard', '*'],
  ])('treats %s as current', async (_, header) => {
    const caller = await user()
    const doc = await created(caller)

    const res = await caller.call(`/v1/saves/${doc.save.id}`, {
      method: 'HEAD',
      headers: { 'If-None-Match': header },
    })

    expect(res.status).toBe(304)
  })

  it('answers HEAD with 304 when current and 200 when stale, with no body and no load', async () => {
    const caller = await user()
    const doc = await created(caller)
    statements.length = 0

    const current = await caller.call(`/v1/saves/${doc.save.id}`, {
      method: 'HEAD',
      headers: { 'If-None-Match': '"0"' },
    })
    const stale = await caller.call(`/v1/saves/${doc.save.id}`, {
      method: 'HEAD',
      headers: { 'If-None-Match': '"5"' },
    })
    const unasked = await caller.call(`/v1/saves/${doc.save.id}`, { method: 'HEAD' })

    expect(current.status).toBe(304)
    expect(stale.status).toBe(200)
    expect(stale.headers.get('etag')).toBe('"0"')
    expect(await stale.text()).toBe('')
    expect(unasked.status).toBe(200)
    expect(statements).toHaveLength(3)
    expect(statements.every((s) => s.includes('save_revisions'))).toBe(true)
  })

  it('answers a stale If-None-Match on GET with the whole save', async () => {
    const caller = await user()
    const doc = await created(caller)

    const res = await caller.call(`/v1/saves/${doc.save.id}`, {
      headers: { 'If-None-Match': '"3"' },
    })

    expect(res.status).toBe(200)
    expect(((await res.json()) as LoadedSave).document.save.id).toBe(doc.save.id)
  })

  it("answers a missing save and another user's save with the same 404", async () => {
    const alice = await user()
    const bob = await user()
    const doc = await created(alice)

    const answers = await Promise.all(
      [
        () => bob.call(`/v1/saves/${doc.save.id}`),
        () => bob.call(`/v1/saves/${randomUUID()}`),
        () => bob.call('/v1/saves/not-a-uuid'),
      ].map(async (send) => {
        const res = await send()
        return { status: res.status, body: await res.text(), etag: res.headers.get('etag') }
      }),
    )

    expect(answers[0]).toEqual({
      status: 404,
      body: JSON.stringify({ error: { kind: 'not_found', message: 'save not found' } }),
      etag: null,
    })
    expect(answers[1]).toEqual(answers[0])
    expect(answers[2]).toEqual(answers[0])
    const head = await bob.call(`/v1/saves/${doc.save.id}`, { method: 'HEAD' })
    expect(head.status).toBe(404)
  })

  it('answers [] to a fresh signed-in user, creating exactly one users row', async () => {
    const caller = await user()

    const answers = await Promise.all([caller.call('/v1/saves'), caller.call('/v1/saves')])
    const again = await caller.call('/v1/saves')

    for (const res of [...answers, again]) {
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual([])
    }
    const { rows } = await owner.query('select id from users where subject = $1', [caller.subject])
    expect(rows).toHaveLength(1)
  })

  it('refuses a caller with no token', async () => {
    const res = await appWithIssuer(db, issuer).request('/v1/saves', { headers: apiHeaders() })
    expect(res.status).toBe(401)
  })

  it('lists every save the caller holds, with is_active from the active-save pointer', async () => {
    const caller = await user()
    const seasonless = newSave()
    seasonless.clubs[0]!.active_season_id = null
    const first = await created(caller, seasonless)
    // No active season on the first, and the same name on both (client ADR 0031 §3).
    const second = await created(caller)
    const put = await caller.call('/v1/active-save', {
      method: 'PUT',
      body: { save_id: second.save.id },
    })
    expect(put.status).toBe(204)

    const res = await caller.call('/v1/saves')

    expect(res.status).toBe(200)
    const list = (await res.json()) as SaveSummary[]
    expect(list).toHaveLength(2)
    expect(list).toEqual(list.map((row) => saveSummarySchema.parse(row)))
    expect(list).toContainEqual({
      id: first.save.id,
      name: 'Test Save',
      manager_name: 'Test Manager',
      save_type: 'single_club',
      game_label: 'FM26',
      edited_at: expect.any(String),
      club_name: 'Test United',
      season_label: null,
      is_active: false,
    })
    expect(list).toContainEqual(
      expect.objectContaining({
        id: second.save.id,
        name: 'Test Save',
        season_label: '2026/27',
        is_active: true,
      }),
    )
  })

  it('lists a save with no active club, naming neither club nor season', async () => {
    const caller = await user()
    const doc = newSave()
    doc.save.active_club_id = null
    await created(caller, doc)

    const list = (await (await caller.call('/v1/saves')).json()) as SaveSummary[]

    expect(list).toMatchObject([{ id: doc.save.id, club_name: null, season_label: null }])
  })

  it('lists the oldest save first, however recently each was edited', async () => {
    const caller = await user()
    const first = await created(caller)
    const second = await created(caller)
    const res = await caller.call(`/v1/saves/${first.save.id}/batches`, {
      method: 'POST',
      body: {
        batch_id: randomUUID(),
        writes: [
          { op: 'update', entity: 'save', row: { ...first.save, name: 'Renamed', version: 1 } },
        ],
      },
    })
    expect(res.status).toBe(200)

    const list = (await (await caller.call('/v1/saves')).json()) as SaveSummary[]

    expect(list.map((row) => [row.id, row.name])).toEqual([
      [first.save.id, 'Renamed'],
      [second.save.id, 'Test Save'],
    ])
    expect(list[0]!.edited_at > list[1]!.edited_at).toBe(true)
  })
})
