import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import type { BatchResult, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { createDb, type Db } from '@/db/client.ts'
import { fullSave } from '../../fixtures/saveDocument.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// POST /v1/saves/{id}/batches (applyBatch), through the full app as a
// signed-in user (ADR 0006, ADR 0009 §2 and §7, ADR 0032 §2).
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

type Write = Record<string, unknown>

describe.skipIf(!appUrl || !ownerUrl)('POST /v1/saves/{id}/batches', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const user = async (database: Db = db): Promise<SignedIn> => {
    const signedIn = await signIn(database, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  // A caller holding the full fixture save, every row at version 1.
  const seeded = async (database: Db = db): Promise<{ caller: SignedIn; doc: SaveBundle }> => {
    const caller = await user(database)
    const doc = fullSave()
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
    batchId: string = randomUUID(),
    extra: Record<string, unknown> = {},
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

  // The players as an update can carry them. The fixture's sided best
  // positions (DCR, MCR) pass validateSave but not validateBatch, which wants
  // the base position, so each is sent as its base.
  const BASE: Record<string, string> = { DCR: 'DC', MCR: 'MC' }
  const editable = (doc: SaveBundle) =>
    doc.players.map((p) => ({
      ...p,
      best_position: BASE[p.best_position ?? ''] ?? p.best_position,
    }))

  const revisionOf = async (saveId: string) => {
    const { rows } = await owner.query<{ revision: string }>(
      'select revision from save_revisions where save_id = $1',
      [saveId],
    )
    return Number(rows[0]!.revision)
  }

  const one = async <T>(sql: string, params: unknown[]): Promise<T | undefined> => {
    const { rows } = await owner.query(sql, params)
    return rows[0] as T | undefined
  }

  const storedKeys = async (caller: SignedIn) => {
    const { rows } = await owner.query('select batch_id from applied_batches where user_id = $1', [
      await caller.userId(owner),
    ])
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

  describe('an applied batch', () => {
    it('answers 200 with each written version and the new revision, and stores its response', async () => {
      const { caller, doc } = await seeded()
      const player = doc.players[0]!
      const batchId = randomUUID()

      const res = await send(
        caller,
        doc.save.id,
        [update('player', { ...player, age: 31 })],
        batchId,
      )

      expect(res.status).toBe(200)
      expect(res.headers.get('cache-control')).toBe('no-store')
      const body = (await res.json()) as BatchResult
      expect(body).toEqual({
        outcome: 'applied',
        batch_id: batchId,
        revision: 1,
        versions: [{ entity: 'player', id: player.id, version: 2 }],
      })
      expect(await one('select age, version from players where id = $1', [player.id])).toEqual({
        age: 31,
        version: '2',
      })
      expect(await revisionOf(doc.save.id)).toBe(1)
      const stored = await one<{ response: unknown }>(
        'select response from applied_batches where batch_id = $1',
        [batchId],
      )
      expect(stored?.response).toEqual(body)
    })

    it('creates, updates and deletes across tables in one action', async () => {
      const { caller, doc } = await seeded()
      const club = doc.clubs[0]!
      const season = {
        id: randomUUID(),
        club_id: club.id,
        label: '2027/28',
        start_date: '2027-07-01',
        end_date: '2028-06-30',
      }

      // Advance Season's shape: a new season, the club pointing at it, and a
      // sale removed. The club is written before the season it points at.
      const res = await send(caller, doc.save.id, [
        update('club', { ...club, active_season_id: season.id }),
        { op: 'create', entity: 'season', row: season },
        {
          op: 'delete',
          entity: 'transfer_plan_sale',
          id: doc.transfer_plan_sales[0]!.id,
          version: 1,
        },
      ])

      expect(res.status).toBe(200)
      const body = (await res.json()) as BatchResult
      expect(body).toMatchObject({ outcome: 'applied', revision: 1 })
      expect(await one('select active_season_id from clubs where id = $1', [club.id])).toEqual({
        active_season_id: season.id,
      })
      expect(await one('select version from seasons where id = $1', [season.id])).toEqual({
        version: '1',
      })
      expect(
        await one('select 1 from transfer_plan_sales where id = $1', [
          doc.transfer_plan_sales[0]!.id,
        ]),
      ).toBeUndefined()
    })

    it('sets the edit time with the revision, for a batch that only deletes too', async () => {
      const { caller, doc } = await seeded()
      const old = '2020-01-01T00:00:00.000Z'
      await owner.query('update save_revisions set edited_at = $2 where save_id = $1', [
        doc.save.id,
        old,
      ])
      const sale = doc.transfer_plan_sales[0]!

      const res = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'transfer_plan_sale', id: sale.id, version: 1 },
      ])

      expect(res.status).toBe(200)
      expect(
        await one(
          `select revision, edited_at > now() - interval '1 minute' as recent
             from save_revisions where save_id = $1`,
          [doc.save.id],
        ),
      ).toEqual({ revision: '1', recent: true })
    })

    it("updates the save's own row", async () => {
      const { caller, doc } = await seeded()

      const res = await send(caller, doc.save.id, [
        update('save', { ...doc.save, name: 'Road to Europe', manager_name: 'Renamed' }),
      ])

      expect(res.status).toBe(200)
      expect(
        await one('select name, manager_name from saves where id = $1', [doc.save.id]),
      ).toEqual({
        name: 'Road to Europe',
        manager_name: 'Renamed',
      })
    })

    it('swaps two depth ranks and replaces a position on the same slot, as one action', async () => {
      const { caller, doc } = await seeded()
      const keeper = doc.formation_positions.find((p) => p.slot_code === 'GK')!
      const first = doc.depth_slots.find((s) => s.formation_position_id === keeper.id)!
      const backup = doc.players.find((p) => p.id !== first.player_id)!
      const second = {
        id: randomUUID(),
        formation_position_id: keeper.id,
        player_id: backup.id,
        rank: 2,
      }
      expect(
        (await send(caller, doc.save.id, [{ op: 'create', entity: 'depth_slot', row: second }]))
          .status,
      ).toBe(200)

      // Each update alone breaks (formation_position_id, rank) until the other lands.
      const swapped = await send(caller, doc.save.id, [
        update('depth_slot', { ...first, rank: 2 }),
        update('depth_slot', { ...second, rank: 1 }),
      ])
      expect(swapped.status).toBe(200)
      const ranks = await owner.query(
        'select id, rank from depth_slots where formation_position_id = $1 order by rank',
        [keeper.id],
      )
      expect(ranks.rows).toEqual([
        { id: second.id, rank: 1 },
        { id: first.id, rank: 2 },
      ])

      // A new GK position is created before the old one is deleted.
      const replacement = { ...keeper, id: randomUUID() }
      const reshaped = await send(caller, doc.save.id, [
        { op: 'create', entity: 'formation_position', row: replacement },
        { op: 'delete', entity: 'formation_position', id: keeper.id, version: 1 },
      ])
      expect(reshaped.status).toBe(200)
      const positions = await owner.query(
        "select id from formation_positions where formation_id = $1 and slot_code = 'GK'",
        [keeper.formation_id],
      )
      expect(positions.rows).toEqual([{ id: replacement.id }])
    })

    it('runs the cascades the local store runs when a player is deleted', async () => {
      const { caller, doc } = await seeded()
      const player = doc.players.find((p) => doc.depth_slots.some((s) => s.player_id === p.id))!

      const res = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'player', id: player.id, version: 1 },
      ])

      expect(res.status).toBe(200)
      for (const table of ['depth_slots', 'player_positions', 'transfer_plan_sales']) {
        const { rows } = await owner.query(`select 1 from ${table} where player_id = $1`, [
          player.id,
        ])
        expect(rows).toEqual([])
      }
    })
  })

  describe('the batch key', () => {
    it('replays a repeated batch with its stored 200 and writes nothing again', async () => {
      const { caller, doc } = await seeded()
      const player = doc.players[0]!
      const writes = [update('player', { ...player, age: 31 })]
      const batchId = randomUUID()
      const first = await (await send(caller, doc.save.id, writes, batchId)).json()

      const again = await send(caller, doc.save.id, writes, batchId)

      expect(again.status).toBe(200)
      expect(await again.json()).toEqual(first)
      expect(await revisionOf(doc.save.id)).toBe(1)
    })

    it('answers key_reused to a different batch, or the same batch on another save', async () => {
      const { caller, doc } = await seeded()
      const other = fullSave()
      await caller.call('/v1/saves', {
        method: 'POST',
        body: { batch_id: randomUUID(), document: other },
      })
      const player = doc.players[0]!
      const writes = [update('player', { ...player, age: 31 })]
      const batchId = randomUUID()
      await send(caller, doc.save.id, writes, batchId)

      const changed = await send(caller, doc.save.id, [update('player', player, 2)], batchId)
      const elsewhere = await send(caller, other.save.id, writes, batchId)

      for (const res of [changed, elsewhere]) {
        expect(res.status).toBe(422)
        expect(await res.json()).toMatchObject({ error: { kind: 'key_reused' } })
      }
      expect(await revisionOf(doc.save.id)).toBe(1)
      expect(await revisionOf(other.save.id)).toBe(0)
    })

    it('records no refused batch, so its retry is judged again', async () => {
      const { caller, doc } = await seeded()
      const player = doc.players[0]!
      const batchId = randomUUID()
      const before = await storedKeys(caller)

      const stale = await send(caller, doc.save.id, [update('player', player, 7)], batchId)
      expect(stale.status).toBe(409)
      expect(await storedKeys(caller)).toBe(before)

      const fixed = await send(caller, doc.save.id, [update('player', player, 1)], batchId)
      expect(fixed.status).toBe(200)
    })

    it("purges the caller's keys older than 24 hours inside the next batch", async () => {
      const { caller, doc } = await seeded()
      const userId = await caller.userId(owner)
      const old = randomUUID()
      await owner.query(
        `insert into applied_batches (user_id, batch_id, request_hash, response, created_at)
         values ($1, $2, decode(repeat('00', 32), 'hex'), 'null', now() - interval '25 hours')`,
        [userId, old],
      )

      await send(caller, doc.save.id, [update('player', doc.players[0]!)])

      expect(await one('select 1 from applied_batches where batch_id = $1', [old])).toBeUndefined()
    })
  })

  describe("ADR 0006's table", () => {
    it('refuses a create on an existing row as stale, with the current row', async () => {
      const { caller, doc } = await seeded()
      const player = doc.players[0]!

      const res = await send(caller, doc.save.id, [{ op: 'create', entity: 'player', row: player }])

      expect(res.status).toBe(409)
      const body = (await res.json()) as BatchResult
      expect(body).toMatchObject({
        outcome: 'conflict',
        revision: 0,
        rows: [
          {
            reason: 'stale',
            entity: 'player',
            id: player.id,
            current: { name: player.name, version: 1 },
          },
        ],
      })
    })

    it('refuses an update or a delete at the wrong version as stale', async () => {
      const { caller, doc } = await seeded()
      const [a, b] = editable(doc)

      const res = await send(caller, doc.save.id, [
        update('player', a!, 2),
        { op: 'delete', entity: 'player', id: b!.id, version: 3 },
      ])

      expect(res.status).toBe(409)
      const body = (await res.json()) as BatchResult
      if (body.outcome !== 'conflict') throw new Error(body.outcome)
      expect(body.rows.map((r) => [r.reason, r.id])).toEqual([
        ['stale', a!.id],
        ['stale', b!.id],
      ])
    })

    it('refuses an update to a missing row as gone, and never re-inserts it', async () => {
      const { caller, doc } = await seeded()
      const ghost = { ...doc.players[0]!, id: randomUUID() }

      const res = await send(caller, doc.save.id, [update('player', ghost)])

      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({
        rows: [{ reason: 'gone', entity: 'player', id: ghost.id }],
      })
      expect(await one('select 1 from players where id = $1', [ghost.id])).toBeUndefined()
    })

    it('applies a delete of a missing row', async () => {
      const { caller, doc } = await seeded()

      const res = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'player', id: randomUUID(), version: 1 },
      ])

      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ outcome: 'applied', revision: 1, versions: [] })
    })

    it('refuses the whole batch when one row is stale, applying none of it', async () => {
      const { caller, doc } = await seeded()
      const [a, b] = editable(doc)

      const res = await send(caller, doc.save.id, [
        update('player', { ...a!, age: 40 }),
        update('player', b!, 9),
      ])

      expect(res.status).toBe(409)
      expect(await one('select age, version from players where id = $1', [a!.id])).toEqual({
        age: a!.age,
        version: '1',
      })
      expect(await revisionOf(doc.save.id)).toBe(0)
    })

    it("answers a Group A failure with 422 and the package's rejections", async () => {
      const { caller, doc } = await seeded()

      const res = await send(caller, doc.save.id, [
        update('player', { ...doc.players[0]!, current_ability_stars: 9 }),
      ])

      expect(res.status).toBe(422)
      const body = (await res.json()) as BatchResult
      expect(body.outcome).toBe('invalid')
      expect(await revisionOf(doc.save.id)).toBe(0)
    })

    it('answers a Group B failure on the end state with 422, writing nothing', async () => {
      const { caller, doc } = await seeded()
      const slot = {
        id: randomUUID(),
        formation_position_id: doc.formation_positions[1]!.id,
        player_id: randomUUID(),
        rank: 1,
      }

      const res = await send(caller, doc.save.id, [
        { op: 'create', entity: 'depth_slot', row: slot },
      ])

      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({
        outcome: 'invalid',
        rejections: [{ entity: 'depth_slot', rule: 'missing_parent' }],
      })
      expect(await one('select 1 from depth_slots where id = $1', [slot.id])).toBeUndefined()
    })
  })

  describe('positions', () => {
    it("replaces a player's whole position set with the player, and keeps it when none is sent", async () => {
      const { caller, doc } = await seeded()
      const twoPositions = doc.players.find(
        (p) => doc.player_positions.filter((pp) => pp.player_id === p.id).length > 1,
      )!
      const player = { ...twoPositions, best_position: 'DC' }
      const slots = async () =>
        (
          await owner.query<{ slot_code: string }>(
            'select slot_code from player_positions where player_id = $1 order by slot_code',
            [player.id],
          )
        ).rows.map((r) => r.slot_code)
      const original = await slots()

      await send(caller, doc.save.id, [update('player', { ...player, age: 30 })])
      expect(await slots()).toEqual(original)

      const res = await send(caller, doc.save.id, [
        { ...update('player', player, 2), positions: ['DL'] },
      ])
      expect(res.status).toBe(200)
      expect(await slots()).toEqual(['DL'])
    })

    it('stores the position set of a player the batch creates', async () => {
      const { caller, doc } = await seeded()
      const player = { ...doc.players[0]!, id: randomUUID(), name: 'New Signing' }

      const res = await send(caller, doc.save.id, [
        { op: 'create', entity: 'player', row: player, positions: ['ST', 'AML'] },
      ])

      expect(res.status).toBe(200)
      const { rows } = await owner.query(
        'select slot_code, club_id from player_positions where player_id = $1 order by slot_code',
        [player.id],
      )
      expect(rows).toEqual([
        { slot_code: 'AML', club_id: player.club_id },
        { slot_code: 'ST', club_id: player.club_id },
      ])
    })
  })

  describe('one save, one owner', () => {
    it('answers 404, identically, for a missing save, a non-UUID id and another user’s save', async () => {
      const alice = await seeded()
      const bob = await user()
      const writes = [update('player', alice.doc.players[0]!)]

      const answers = [
        await send(bob, alice.doc.save.id, writes),
        await send(bob, randomUUID(), writes),
        await send(bob, 'not-a-uuid', writes),
      ]

      for (const res of answers) {
        expect(res.status).toBe(404)
        expect(await res.json()).toEqual({
          error: { kind: 'not_found', message: 'save not found' },
        })
      }
      expect(await storedKeys(bob)).toBe(0)
      expect(await revisionOf(alice.doc.save.id)).toBe(0)
    })

    it('refuses a create on an id the caller holds in another save as stale, with that row', async () => {
      const { caller, doc } = await seeded()
      const other = fullSave()
      await caller.call('/v1/saves', {
        method: 'POST',
        body: { batch_id: randomUUID(), document: other },
      })
      const theirs = other.players[0]!

      const res = await send(caller, doc.save.id, [
        { op: 'create', entity: 'player', row: { ...theirs, club_id: doc.clubs[0]!.id } },
      ])

      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({
        outcome: 'conflict',
        revision: 0,
        rows: [
          { reason: 'stale', entity: 'player', id: theirs.id, current: { name: theirs.name } },
        ],
      })
      expect(await revisionOf(doc.save.id)).toBe(0)
    })

    it('treats a row of another of the caller’s saves as absent: gone to update, untouched by a delete', async () => {
      const { caller, doc } = await seeded()
      const other = fullSave()
      await caller.call('/v1/saves', {
        method: 'POST',
        body: { batch_id: randomUUID(), document: other },
      })
      const theirs = other.players[0]!

      const updated = await send(caller, doc.save.id, [update('player', theirs)])
      expect(updated.status).toBe(409)
      expect(await updated.json()).toMatchObject({ rows: [{ reason: 'gone', id: theirs.id }] })

      const deleted = await send(caller, doc.save.id, [
        { op: 'delete', entity: 'player', id: theirs.id, version: 1 },
      ])
      expect(deleted.status).toBe(200)
      expect(await one('select version from players where id = $1', [theirs.id])).toEqual({
        version: '1',
      })
    })

    it('refuses a create on an id another user holds with an opaque 422', async () => {
      const alice = await seeded()
      const bob = await seeded()
      const taken = { ...bob.doc.players[0]!, id: alice.doc.players[0]!.id }

      const res = await send(bob.caller, bob.doc.save.id, [
        { op: 'create', entity: 'player', row: taken },
      ])

      expect(res.status).toBe(422)
      const text = await res.text()
      expect(text).not.toContain(alice.doc.players[0]!.name)
      expect(JSON.parse(text)).toMatchObject({
        outcome: 'invalid',
        rejections: [{ entity: 'batch', rule: 'duplicate' }],
      })
      expect(await revisionOf(bob.doc.save.id)).toBe(0)
    })

    it('refuses a body with no usable batch_id as malformed', async () => {
      const { caller, doc } = await seeded()

      for (const body of ['[]', JSON.stringify({ writes: [] })]) {
        const res = await caller.call(`/v1/saves/${doc.save.id}/batches`, { method: 'POST', body })
        expect(res.status).toBe(422)
        expect(await res.json()).toMatchObject({ error: { kind: 'malformed' } })
      }
    })
  })

  describe('concurrency', () => {
    it('serialises two batches on one save, so their revisions are consecutive', async () => {
      const { caller, doc } = await seeded()
      const [a, b] = editable(doc)

      const answers = await Promise.all([
        send(caller, doc.save.id, [update('player', { ...a!, age: 20 })]),
        send(caller, doc.save.id, [update('player', { ...b!, age: 21 })]),
      ])

      const bodies = (await Promise.all(answers.map((res) => res.json()))) as BatchResult[]
      expect(answers.map((res) => res.status)).toEqual([200, 200])
      expect(
        bodies.map((body) => (body.outcome === 'applied' ? body.revision : -1)).sort(),
      ).toEqual([1, 2])
      expect(await revisionOf(doc.save.id)).toBe(2)
    })

    it('refuses the loser of two edits to one row as stale once the winner commits', async () => {
      const { caller, doc } = await seeded()
      const player = doc.players[0]!

      const answers = await Promise.all([
        send(caller, doc.save.id, [update('player', { ...player, age: 20 })]),
        send(caller, doc.save.id, [update('player', { ...player, age: 21 })]),
      ])

      expect(answers.map((res) => res.status).sort()).toEqual([200, 409])
      expect(await revisionOf(doc.save.id)).toBe(1)
    })
  })

  it('answers an unexpected database error with a 500 and keeps nothing', async () => {
    const failing: Db = {
      ...db,
      withUser: (userId, fn) =>
        db.withUser(userId, (tx) =>
          fn({
            query: (text, params) =>
              text.startsWith('update players')
                ? Promise.reject(new Error('disk full'))
                : tx.query(text, params),
          }),
        ),
    }
    const { caller, doc } = await seeded(failing)
    const batchId = randomUUID()

    const res = await send(caller, doc.save.id, [update('player', doc.players[0]!)], batchId)

    expect(res.status).toBe(500)
    expect(await revisionOf(doc.save.id)).toBe(0)
    expect(
      await one('select 1 from applied_batches where batch_id = $1', [batchId]),
    ).toBeUndefined()
  })
})
