import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import type { SaveBundle, Snapshot } from '@thoross/fm-squad-planner-shared'
import { createDb, type Db } from '@/db/client.ts'
import { newSave } from '../../fixtures/saveDocument.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// Snapshots and undo (ADR 0009 §6, ADR 0021), through the full app as a
// signed-in user: Advance Season stores its undo record with its batch,
// GET /v1/saves/{id}/snapshot returns it, and the undo is an ordinary batch
// that consumes it.
// Direct, not through PgBouncer: its one backend is shared with every spec, so
// another spec's delete waiting on withSnapshotsLocked would stall this one.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL

type Write = Record<string, unknown>

describe.skipIf(!appUrl || !ownerUrl)('snapshots and undo', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const user = async (): Promise<SignedIn> => {
    const signedIn = await signIn(db, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  // A caller holding a new save: one club, its season and two players, every
  // row at version 1.
  const seeded = async (): Promise<{ caller: SignedIn; doc: SaveBundle }> => {
    const caller = await user()
    const doc = newSave()
    const res = await caller.call('/v1/saves', {
      method: 'POST',
      body: { batch_id: randomUUID(), document: doc },
    })
    expect(res.status).toBe(201)
    return { caller, doc }
  }

  const send = (
    caller: SignedIn,
    saveId: string,
    writes: Write[],
    extra: Record<string, unknown> = {},
    batchId: string = randomUUID(),
  ) =>
    caller.call(`/v1/saves/${saveId}/batches`, {
      method: 'POST',
      body: { batch_id: batchId, writes, ...extra },
    })

  const update = (entity: string, row: object, version = 1): Write => ({
    op: 'update',
    entity,
    row: { ...row, version },
  })

  const getSnapshot = (caller: SignedIn, saveId: string) =>
    caller.call(`/v1/saves/${saveId}/snapshot`)

  const storedRecord = async (saveId: string): Promise<unknown> => {
    const { rows } = await owner.query<{ record: unknown }>(
      'select record from snapshots where save_id = $1',
      [saveId],
    )
    return rows[0]?.record
  }

  // Advance Season on a new save: a new season the club points at, every
  // player a year older, and the undo record that reverses it.
  const advance = (doc: SaveBundle) => {
    const club = doc.clubs[0]!
    const season = {
      id: randomUUID(),
      club_id: club.id,
      label: '2027/28',
      start_date: '2027-07-01',
      end_date: '2028-06-30',
    }
    const snapshot: Snapshot = {
      kind: 'advance_season',
      club_id: club.id,
      previous_season_id: club.active_season_id,
      created_season_id: season.id,
      aged_player_ids: doc.players.map((p) => p.id),
      taken_at: '2026-11-23T10:00:00.000Z',
    }
    const writes: Write[] = [
      update('club', { ...club, active_season_id: season.id }),
      { op: 'create', entity: 'season', row: season },
      ...doc.players.map((p) => update('player', { ...p, age: (p.age ?? 0) + 1 })),
    ]
    return { club, season, snapshot, writes }
  }

  // A save that has advanced once, with its undo record stored.
  const advanced = async () => {
    const { caller, doc } = await seeded()
    const step = advance(doc)
    const res = await send(caller, doc.save.id, step.writes, { snapshot: step.snapshot })
    expect(res.status).toBe(200)
    return { caller, doc, ...step }
  }

  // Runs `act` while the owner holds the snapshots table in ACCESS EXCLUSIVE
  // mode, which blocks any statement that reads or writes it. `act` must
  // finish on its own: a request that touched the table would wait out the
  // deadline instead.
  const withSnapshotsLocked = async <T>(act: () => Promise<T>): Promise<T> => {
    const locker = new pg.Client({ connectionString: ownerUrl })
    await locker.connect()
    try {
      await locker.query('begin')
      await locker.query('lock table snapshots in access exclusive mode')
      let timer: NodeJS.Timeout | undefined
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('the request touched snapshots')), 3000)
      })
      try {
        return await Promise.race([act(), deadline])
      } finally {
        clearTimeout(timer)
      }
    } finally {
      await locker.query('rollback')
      await locker.end()
    }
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

  describe('taking a snapshot', () => {
    it('stores the record with its batch, and GET returns it as written', async () => {
      const { caller, doc, snapshot } = await advanced()

      const res = await getSnapshot(caller, doc.save.id)

      expect(res.status).toBe(200)
      expect(res.headers.get('cache-control')).toBe('no-store')
      expect(await res.json()).toEqual(snapshot)
      expect(await storedRecord(doc.save.id)).toEqual(snapshot)
    })

    it('replaces the save’s one record on the next Advance Season', async () => {
      const { caller, doc, season } = await advanced()
      const club = { ...doc.clubs[0]!, active_season_id: season.id }
      const next = {
        id: randomUUID(),
        club_id: club.id,
        label: '2028/29',
        start_date: '2028-07-01',
        end_date: '2029-06-30',
      }
      const snapshot: Snapshot = {
        kind: 'advance_season',
        club_id: club.id,
        previous_season_id: season.id,
        created_season_id: next.id,
        aged_player_ids: [],
        taken_at: '2026-11-24T10:00:00.000Z',
      }

      const res = await send(
        caller,
        doc.save.id,
        [
          update('club', { ...club, active_season_id: next.id }, 2),
          { op: 'create', entity: 'season', row: next },
        ],
        { snapshot },
      )

      expect(res.status).toBe(200)
      expect(await (await getSnapshot(caller, doc.save.id)).json()).toEqual(snapshot)
      const { rows } = await owner.query('select 1 from snapshots where save_id = $1', [
        doc.save.id,
      ])
      expect(rows).toHaveLength(1)
    })

    it('refuses a record of the wrong shape with 422, storing nothing', async () => {
      const { caller, doc } = await seeded()
      const step = advance(doc)

      const res = await send(caller, doc.save.id, step.writes, {
        snapshot: { ...step.snapshot, kind: 'promotion' },
      })

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        outcome: 'invalid',
        rejections: [{ entity: 'snapshot', rule: 'shape', path: ['kind'] }],
      })
      expect(await storedRecord(doc.save.id)).toBeUndefined()
    })

    it('refuses a record naming a player the save does not hold once the batch has run', async () => {
      const { caller, doc } = await seeded()
      const step = advance(doc)
      const leaving = doc.players[1]!
      const writes = [
        ...step.writes.filter((w) => (w['row'] as { id?: string } | undefined)?.id !== leaving.id),
        { op: 'delete', entity: 'player', id: leaving.id, version: 1 },
      ]

      const res = await send(caller, doc.save.id, writes, { snapshot: step.snapshot })

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        rejections: [{ entity: 'snapshot', rule: 'missing_parent', path: ['aged_player_ids', 1] }],
      })
      expect(await storedRecord(doc.save.id)).toBeUndefined()
      expect(await (await getSnapshot(caller, doc.save.id)).json()).toBeNull()
    })

    it('refuses a record whose created season the same batch does not create', async () => {
      const { caller, doc } = await seeded()
      const step = advance(doc)

      const res = await send(caller, doc.save.id, step.writes, {
        snapshot: { ...step.snapshot, created_season_id: randomUUID() },
      })

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        rejections: [{ entity: 'snapshot', rule: 'missing_parent', path: ['created_season_id'] }],
      })
    })

    it('refuses a batch that both takes and consumes a snapshot with 422', async () => {
      const { caller, doc } = await seeded()
      const step = advance(doc)

      const res = await send(caller, doc.save.id, step.writes, {
        snapshot: step.snapshot,
        consume_snapshot: true,
      })

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        rejections: [{ entity: 'batch', rule: 'shape', path: ['consume_snapshot'] }],
      })
      expect(await storedRecord(doc.save.id)).toBeUndefined()
    })

    it('replays a retried Advance Season without writing the record twice', async () => {
      const { caller, doc } = await seeded()
      const step = advance(doc)
      const batchId = randomUUID()

      const first = await send(
        caller,
        doc.save.id,
        step.writes,
        { snapshot: step.snapshot },
        batchId,
      )
      const again = await send(
        caller,
        doc.save.id,
        step.writes,
        { snapshot: step.snapshot },
        batchId,
      )

      expect(first.status).toBe(200)
      expect(again.status).toBe(200)
      expect(await again.json()).toEqual(await first.json())
      expect(await storedRecord(doc.save.id)).toEqual(step.snapshot)
    })
  })

  describe('GET /v1/saves/{id}/snapshot', () => {
    it('answers 200 with null when the save has no snapshot', async () => {
      const { caller, doc } = await seeded()

      const res = await getSnapshot(caller, doc.save.id)

      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toMatch(/^application\/json/)
      expect(await res.text()).toBe('null')
    })

    it("answers a missing save, another user's save and a non-UUID id with the same 404", async () => {
      const { doc } = await advanced()
      const stranger = await user()

      for (const id of [doc.save.id, randomUUID(), 'not-a-uuid']) {
        const res = await getSnapshot(stranger, id)
        expect(res.status).toBe(404)
        expect(await res.json()).toMatchObject({ error: { kind: 'not_found' } })
      }
    })
  })

  describe('undo', () => {
    it('is an ordinary conditional batch that reverses the advance and consumes the record', async () => {
      const { caller, doc, club, season } = await advanced()

      const res = await send(
        caller,
        doc.save.id,
        [
          update('club', club, 2),
          ...doc.players.map((p) => update('player', p, 2)),
          { op: 'delete', entity: 'season', id: season.id, version: 1 },
        ],
        { consume_snapshot: true },
      )

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ outcome: 'applied', revision: 2 })
      expect(await (await getSnapshot(caller, doc.save.id)).json()).toBeNull()
      expect(await storedRecord(doc.save.id)).toBeUndefined()
      const { rows } = await owner.query('select 1 from seasons where id = $1', [season.id])
      expect(rows).toEqual([])
    })

    it('keeps the record when the undo is refused because the save moved on', async () => {
      const { caller, doc, club, season, snapshot } = await advanced()

      // Based on the save before the advance: the club is at version 2 now.
      const res = await send(
        caller,
        doc.save.id,
        [update('club', club, 1), { op: 'delete', entity: 'season', id: season.id, version: 1 }],
        { consume_snapshot: true },
      )

      expect(res.status).toBe(409)
      expect(await storedRecord(doc.save.id)).toEqual(snapshot)
    })

    it('consumes nothing harmlessly when the save holds no record', async () => {
      const { caller, doc } = await seeded()

      const res = await send(
        caller,
        doc.save.id,
        [update('player', { ...doc.players[0]!, age: 30 })],
        { consume_snapshot: true },
      )

      expect(res.status).toBe(200)
      expect(await (await getSnapshot(caller, doc.save.id)).json()).toBeNull()
    })
  })

  describe('a batch that makes the snapshot moot', () => {
    it('refuses deleting the snapshot’s club without consuming it, naming the rule', async () => {
      const { caller, doc, club, snapshot } = await advanced()

      const res = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'club', id: club.id, version: 2 },
      ])

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        outcome: 'invalid',
        rejections: [{ entity: 'snapshot', rule: 'dangling_pointer' }],
      })
      const { rows } = await owner.query('select 1 from clubs where id = $1', [club.id])
      expect(rows).toHaveLength(1)
      expect(await storedRecord(doc.save.id)).toEqual(snapshot)
    })

    it('refuses deleting the created season without consuming it', async () => {
      const { caller, doc, season } = await advanced()

      const res = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'season', id: season.id, version: 1 },
      ])

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        rejections: [{ entity: 'snapshot', rule: 'dangling_pointer' }],
      })
    })

    it('accepts deleting the club when the batch consumes the snapshot', async () => {
      const { caller, doc, club } = await advanced()

      const res = await send(
        caller,
        doc.save.id,
        [{ op: 'delete', entity: 'club', id: club.id, version: 2 }],
        { consume_snapshot: true },
      )

      expect(res.status).toBe(200)
      expect(await storedRecord(doc.save.id)).toBeUndefined()
    })

    it('allows deleting the previous season or an aged player, keeping the record', async () => {
      const { caller, doc, snapshot } = await advanced()
      const previous = snapshot.previous_season_id!

      const res = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'season', id: previous, version: 1 },
        { op: 'delete', entity: 'player', id: snapshot.aged_player_ids[0]!, version: 2 },
      ])

      expect(res.status).toBe(200)
      expect(await storedRecord(doc.save.id)).toEqual(snapshot)
    })

    it('allows deleting a club or season when the save has no snapshot', async () => {
      const { caller, doc } = await seeded()

      const res = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'club', id: doc.clubs[0]!.id, version: 1 },
      ])

      expect(res.status).toBe(200)
    })
  })

  describe('reading the snapshots table only when it is needed', () => {
    it('lists and loads saves without touching it', async () => {
      const { caller, doc } = await advanced()

      const [list, load] = await withSnapshotsLocked(() =>
        Promise.all([caller.call('/v1/saves'), caller.call(`/v1/saves/${doc.save.id}`)]),
      )

      expect(list.status).toBe(200)
      expect(load.status).toBe(200)
      expect(JSON.stringify(await load.json())).not.toContain('advance_season')
    })

    it('applies a batch that deletes no club or season without reading it', async () => {
      const { caller, doc, snapshot } = await advanced()

      const res = await withSnapshotsLocked(() =>
        send(caller, doc.save.id, [
          { op: 'delete', entity: 'player', id: snapshot.aged_player_ids[0]!, version: 2 },
        ]),
      )

      expect(res.status).toBe(200)
    })
  })

  it('goes with its save when the save is deleted', async () => {
    const { caller, doc } = await advanced()

    const res = await caller.call(`/v1/saves/${doc.save.id}`, {
      method: 'DELETE',
      headers: { 'If-Match': '"1"' },
    })

    expect(res.status).toBe(204)
    expect(await storedRecord(doc.save.id)).toBeUndefined()
    expect((await getSnapshot(caller, doc.save.id)).status).toBe(404)
  })
})
