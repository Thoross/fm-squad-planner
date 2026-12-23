// The SaveStore conformance spec (ADR 0020 §1): one suite over the whole
// contract of ADR 0002 as amended by ADRs 0003 and 0004 and server ADRs 0006,
// 0009 and 0021. Every implementation runs it — the local store over real
// IndexedDB, and the remote store over the real API image — so the two cannot
// drift. It speaks only through `SaveStore`.
import { describe, expect, it } from 'vite-plus/test'
import type {
  BatchResult,
  BatchWrite,
  SaveBundle,
  SaveStore,
} from '@thoross/fm-squad-planner-shared'
import { batch, fullSave, season, snapshotFor, takeSeasonSnapshot } from './testing/fixtures'
import { id, player } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

/** Builds a store with no saves in it. Called once per test. */
export type MakeStore = () => Promise<SaveStore>

function expectOutcome<Outcome extends BatchResult['outcome']>(
  result: BatchResult,
  outcome: Outcome,
): asserts result is Extract<BatchResult, { outcome: Outcome }> {
  expect(result.outcome).toBe(outcome)
}

/** A store holding one freshly created save, loaded back. */
async function withSave(makeStore: MakeStore) {
  const store = await makeStore()
  const doc: SaveBundle = newSave()
  const created = await store.createSave(doc, id())
  if (created.outcome !== 'applied') {
    throw new Error(`createSave: ${created.outcome}`)
  }
  const loaded = await store.loadSave(doc.save.id)
  const { save, clubs, players } = loaded.document
  const saveId = save.id
  return {
    store,
    loaded,
    saveId,
    theClub: clubs[0],
    target: players[0],
    applyWrites: (writes: BatchWrite[]) => store.applyBatch(saveId, batch(writes)),
  }
}

/** A stored season and its undo snapshot, available for the next operation. */
async function withSeasonSnapshot(makeStore: MakeStore) {
  const { store, saveId, theClub } = await withSave(makeStore)
  return { store, saveId, theClub, ...(await takeSeasonSnapshot(store, saveId, theClub, 2027)) }
}

export function describeSaveStore(name: string, makeStore: MakeStore): void {
  describe(`SaveStore conformance: ${name}`, () => {
    describe('createSave and loadSave', () => {
      it('creates a save that loads back whole, every row at version 1', async () => {
        const store = await makeStore()
        const doc = newSave()

        const result = await store.createSave(doc, crypto.randomUUID())

        expect(result.outcome).toBe('applied')
        const loaded = await store.loadSave(doc.save.id)
        expect(loaded.document.save.manager_name).toBe('Test Manager')
        expect(loaded.document.players.map((p) => p.name).sort()).toEqual([
          'Alan Able',
          'Bob Baker',
        ])
        expect(loaded.document.save.version).toBe(1)
        expect(loaded.document.clubs[0].version).toBe(1)
        expect(loaded.document.players.every((p) => p.version === 1)).toBe(true)
      })

      it('creates a save with a row in every collection, each at version 1', async () => {
        const store = await makeStore()
        const doc = fullSave()

        const result = await store.createSave(doc, id())

        expectOutcome(result, 'applied')
        expect(result.versions).toHaveLength(23)
        expect(result.versions.every((v) => v.version === 1)).toBe(true)
        const { document } = await store.loadSave(doc.save.id)
        const rows = [
          document.save,
          ...document.clubs,
          ...document.seasons,
          ...document.players,
          ...document.formations,
          ...document.formation_positions,
          ...document.depth_slots,
          ...document.transfer_plans,
          ...document.transfer_plan_sales,
          ...document.transfer_plan_targets,
        ]
        expect(rows).toHaveLength(23)
        expect(rows.every((row) => row.version === 1)).toBe(true)
        expect(document.player_positions).toHaveLength(5)
      })

      it('refuses a document that fails validation, and creates nothing', async () => {
        const store = await makeStore()
        const doc = newSave()
        const broken = { ...doc, players: [{ ...doc.players[0], club_id: id() }] }

        const result = await store.createSave(broken, id())

        expectOutcome(result, 'invalid')
        expect(result.rejections.some((r) => r.rule === 'missing_parent')).toBe(true)
        expect(await store.listSaves()).toEqual([])
      })

      it('replays a retried create with the same batch key', async () => {
        const store = await makeStore()
        const doc = newSave()
        const key = id()

        const first = await store.createSave(doc, key)
        const retry = await store.createSave(doc, key)

        expect(retry).toEqual(first)
      })

      it('refuses a second create of the same save under a new key as stale', async () => {
        const store = await makeStore()
        const doc = newSave()
        await store.createSave(doc, id())

        const again = await store.createSave(doc, id())

        expectOutcome(again, 'conflict')
        expect(again.rows).toEqual([
          expect.objectContaining({ reason: 'stale', entity: 'save', id: doc.save.id }),
        ])
      })

      it('lists the save, active once set', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        // The API leaves this to the caller (server ADR 0010).
        await store.setActiveSave(saveId)

        expect(await store.listSaves()).toEqual([
          {
            id: loaded.document.save.id,
            name: 'Test Manager',
            manager_name: 'Test Manager',
            save_type: 'single_club',
            game_label: 'FM26',
            edited_at: expect.any(String),
            club_name: 'Test United',
            season_label: '2026/27',
            is_active: true,
          },
        ])
      })

      it('lists no club or season for a save with no active club, and no season for a club without', async () => {
        const store = await makeStore()
        const doc = newSave()
        doc.clubs[0].active_season_id = null
        await store.createSave(doc, id())
        expect(await store.listSaves()).toMatchObject([
          { club_name: 'Test United', season_label: null },
        ])

        const { document } = await store.loadSave(doc.save.id)
        await store.applyBatch(
          doc.save.id,
          batch([
            {
              op: 'update',
              entity: 'save',
              row: { ...document.save, active_club_id: null, version: 1 },
            },
          ]),
        )
        expect(await store.listSaves()).toMatchObject([{ club_name: null, season_label: null }])
      })

      it('moves the edit time with every applied batch, one that only deletes included', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const [before] = await store.listSaves()
        await new Promise((resolve) => setTimeout(resolve, 5))

        const result = await store.applyBatch(
          saveId,
          batch([
            { op: 'delete', entity: 'player', id: loaded.document.players[0].id, version: 1 },
          ]),
        )

        expect(result.outcome).toBe('applied')
        const [after] = await store.listSaves()
        expect(Date.parse(after.edited_at)).toBeGreaterThan(Date.parse(before.edited_at))
      })
    })

    describe('applyBatch: versions and revision', () => {
      it("applies a batch, returning each written row's new version and a bumped revision", async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const clubId = loaded.document.clubs[0].id
        const existing = loaded.document.players[0]
        const signing = player(clubId, 'Cal Carter')

        const result = await store.applyBatch(
          saveId,
          batch([
            { op: 'update', entity: 'player', row: { ...existing, age: 25, version: 1 } },
            { op: 'create', entity: 'player', row: signing, positions: ['GK'] },
          ]),
        )

        expect(result).toMatchObject({
          outcome: 'applied',
          revision: loaded.revision + 1,
          versions: expect.arrayContaining([
            { entity: 'player', id: existing.id, version: 2 },
            { entity: 'player', id: signing.id, version: 1 },
          ]),
        })
        const after = await store.loadSave(saveId)
        expect(after.revision).toBe(loaded.revision + 1)
        expect(after.document.players.find((p) => p.id === existing.id)).toMatchObject({
          age: 25,
          version: 2,
        })
        expect(after.document.player_positions).toContainEqual({
          player_id: signing.id,
          slot_code: 'GK',
        })
      })

      it('bumps the revision once per batch, which isCurrent compares', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const target = loaded.document.players[0]

        expect(await store.isCurrent(saveId, loaded.revision)).toBe(true)
        await store.applyBatch(
          saveId,
          batch([{ op: 'update', entity: 'player', row: { ...target, age: 30, version: 1 } }]),
        )

        expect(await store.isCurrent(saveId, loaded.revision)).toBe(false)
        expect(await store.isCurrent(saveId, loaded.revision + 1)).toBe(true)
      })

      it('updates the save row itself', async () => {
        const { store, loaded } = await withSave(makeStore)
        const save = loaded.document.save

        const result = await store.applyBatch(
          save.id,
          batch([
            { op: 'update', entity: 'save', row: { ...save, manager_name: 'Renamed', version: 1 } },
          ]),
        )

        expect(result.outcome).toBe('applied')
        expect((await store.loadSave(save.id)).document.save).toMatchObject({
          manager_name: 'Renamed',
          version: 2,
        })
      })

      it('bumps a row once for its update and again when a later delete nulls its pointer', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const club = loaded.document.clubs[0]
        const season = loaded.document.seasons[0]
        expect(club.active_season_id).toBe(season.id)

        // The server's version trigger fires on the update and again on the
        // foreign key's SET NULL, both in the batch's one transaction (server
        // ADR 0006). The returned version is the update's; the row moves past it.
        const result = await store.applyBatch(
          saveId,
          batch([
            { op: 'update', entity: 'club', row: { ...club, name: 'Renamed FC', version: 1 } },
            { op: 'delete', entity: 'season', id: season.id, version: 1 },
          ]),
        )

        expect(result).toMatchObject({
          outcome: 'applied',
          versions: expect.arrayContaining([{ entity: 'club', id: club.id, version: 2 }]),
        })
        expect((await store.loadSave(saveId)).document.clubs[0]).toMatchObject({
          name: 'Renamed FC',
          active_season_id: null,
          version: 3,
        })
      })
    })

    describe('applyBatch: conflicts', () => {
      it('refuses an update on a stale base version, returning the current row', async () => {
        const { loaded, target, applyWrites } = await withSave(makeStore)
        await applyWrites([
          { op: 'update', entity: 'player', row: { ...target, age: 30, version: 1 } },
        ])

        const stale = await applyWrites([
          { op: 'update', entity: 'player', row: { ...target, age: 40, version: 1 } },
        ])

        expect(stale).toMatchObject({
          outcome: 'conflict',
          revision: loaded.revision + 1,
          rows: [
            {
              reason: 'stale',
              entity: 'player',
              id: target.id,
              current: expect.objectContaining({ age: 30, version: 2 }),
            },
          ],
        })
      })

      it('refuses an update to a row deleted elsewhere as gone', async () => {
        const { target, applyWrites } = await withSave(makeStore)
        await applyWrites([{ op: 'delete', entity: 'player', id: target.id, version: 1 }])

        const gone = await applyWrites([
          { op: 'update', entity: 'player', row: { ...target, age: 40, version: 1 } },
        ])

        expect(gone).toMatchObject({
          outcome: 'conflict',
          rows: [{ reason: 'gone', entity: 'player', id: target.id }],
        })
      })

      it('treats deleting a row that is already gone as success', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const target = loaded.document.players[0]
        const remove = { op: 'delete', entity: 'player', id: target.id, version: 1 } as const
        await store.applyBatch(saveId, batch([remove]))

        const again = await store.applyBatch(saveId, batch([remove]))

        expect(again.outcome).toBe('applied')
      })

      it('applies a batch wholly or not at all', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const [first, second] = loaded.document.players
        const newcomer = player(loaded.document.clubs[0].id, 'Dan Dyer')

        const result = await store.applyBatch(
          saveId,
          batch([
            { op: 'create', entity: 'player', row: newcomer },
            { op: 'update', entity: 'player', row: { ...first, age: 31, version: 1 } },
            { op: 'update', entity: 'player', row: { ...second, age: 32, version: 7 } },
          ]),
        )

        expect(result.outcome).toBe('conflict')
        const after = await store.loadSave(saveId)
        expect(after.revision).toBe(loaded.revision)
        expect(after.document).toEqual(loaded.document)
      })

      it('reports every refused row, not only the first', async () => {
        const { store, loaded } = await withSave(makeStore)
        const [first, second] = loaded.document.players

        const result = await store.applyBatch(
          loaded.document.save.id,
          batch([
            { op: 'update', entity: 'player', row: { ...first, version: 9 } },
            { op: 'update', entity: 'player', row: { ...second, version: 9 } },
          ]),
        )

        expectOutcome(result, 'conflict')
        expect(result.rows.map((r) => r.id).sort()).toEqual([first.id, second.id].sort())
      })
    })

    describe('applyBatch: re-validation', () => {
      it('refuses a malformed row with Group A rejections, applying nothing', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const target = loaded.document.players[0]

        const result = await store.applyBatch(
          saveId,
          batch([
            {
              op: 'update',
              entity: 'player',
              row: { ...target, current_ability_stars: 3.2, version: 1 },
            },
          ]),
        )

        expectOutcome(result, 'invalid')
        expect(result.rejections[0]).toMatchObject({ entity: 'player', rule: 'shape' })
        expect(await store.isCurrent(saveId, loaded.revision)).toBe(true)
      })

      it('refuses a batch whose rows break Group B against the save it would leave', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const orphan = player(id(), 'Nobody Knows')

        const result = await store.applyBatch(
          saveId,
          batch([{ op: 'create', entity: 'player', row: orphan }]),
        )

        expectOutcome(result, 'invalid')
        expect(result.rejections).toContainEqual(
          expect.objectContaining({ entity: 'player', id: orphan.id, rule: 'missing_parent' }),
        )
        expect(await store.isCurrent(saveId, loaded.revision)).toBe(true)
      })

      it('judges Group B on the whole save, so a delete can invalidate an untouched row', async () => {
        const { store, loaded } = await withSave(makeStore)
        const save = loaded.document.save
        const theClub = loaded.document.clubs[0]

        // Deleting the active club nulls the save's pointer, as the server's
        // foreign key does, so the batch stays valid.
        const result = await store.applyBatch(
          save.id,
          batch([{ op: 'delete', entity: 'club', id: theClub.id, version: 1 }]),
        )

        expect(result.outcome).toBe('applied')
        const after = await store.loadSave(save.id)
        expect(after.document.clubs).toEqual([])
        expect(after.document.seasons).toEqual([])
        expect(after.document.players).toEqual([])
        expect(after.document.save.active_club_id).toBeNull()
      })

      it("takes a deleted player's positions with it", async () => {
        const { store, saveId, target, applyWrites } = await withSave(makeStore)
        await applyWrites([
          {
            op: 'update',
            entity: 'player',
            row: { ...target, version: 1 },
            positions: ['DCL', 'DCR'],
          },
        ])

        await applyWrites([{ op: 'delete', entity: 'player', id: target.id, version: 2 }])

        const after = await store.loadSave(saveId)
        expect(after.document.player_positions.filter((p) => p.player_id === target.id)).toEqual([])
      })

      it("replaces a player's positions with the ones an update carries, leaving others alone", async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const [moved, untouched] = loaded.document.players
        await store.applyBatch(
          saveId,
          batch([
            {
              op: 'update',
              entity: 'player',
              row: { ...moved, version: 1 },
              positions: ['DCL', 'DCR'],
            },
            {
              op: 'update',
              entity: 'player',
              row: { ...untouched, version: 1 },
              positions: ['MCL'],
            },
          ]),
        )

        await store.applyBatch(
          saveId,
          batch([
            { op: 'update', entity: 'player', row: { ...moved, version: 2 }, positions: ['GK'] },
          ]),
        )

        const after = await store.loadSave(saveId)
        const slotsOf = (playerId: string) =>
          after.document.player_positions
            .filter((p) => p.player_id === playerId)
            .map((p) => p.slot_code)
        expect(slotsOf(moved.id)).toEqual(['GK'])
        expect(slotsOf(untouched.id)).toEqual(['MCL'])
      })
    })

    describe('snapshots', () => {
      it('stores the snapshot in the batch that carries it, and loadSave never returns it', async () => {
        const { store, loaded, saveId, theClub } = await withSave(makeStore)
        const next = season(theClub.id, 2027)
        const snapshot = snapshotFor(
          theClub,
          next,
          loaded.document.players.map((p) => p.id),
        )

        const result = await store.applyBatch(
          saveId,
          batch(
            [
              { op: 'create', entity: 'season', row: next },
              {
                op: 'update',
                entity: 'club',
                row: { ...theClub, active_season_id: next.id, version: 1 },
              },
            ],
            { snapshot },
          ),
        )

        expect(result.outcome).toBe('applied')
        expect(await store.getSnapshot(saveId)).toEqual(snapshot)
        expect(Object.keys(await store.loadSave(saveId))).toEqual(
          expect.not.arrayContaining(['snapshot']),
        )
      })

      it('has no snapshot until one is taken', async () => {
        const { store, saveId } = await withSave(makeStore)

        expect(await store.getSnapshot(saveId)).toBeNull()
      })

      it('replaces the snapshot with the next one taken', async () => {
        const { store, saveId, theClub } = await withSeasonSnapshot(makeStore)
        const second = season(theClub.id, 2028)

        const later = snapshotFor(theClub, second)
        await store.applyBatch(
          saveId,
          batch([{ op: 'create', entity: 'season', row: second }], { snapshot: later }),
        )

        expect(await store.getSnapshot(saveId)).toEqual(later)
      })

      it('consumes the snapshot in the batch that carries consume_snapshot', async () => {
        const { store, saveId, next } = await withSeasonSnapshot(makeStore)

        const undo = await store.applyBatch(
          saveId,
          batch([{ op: 'delete', entity: 'season', id: next.id, version: 1 }], {
            consume_snapshot: true,
          }),
        )

        expect(undo.outcome).toBe('applied')
        expect(await store.getSnapshot(saveId)).toBeNull()
      })

      it('keeps the snapshot when a batch carrying it is refused', async () => {
        const { store, saveId, next, snapshot } = await withSeasonSnapshot(makeStore)

        const refused = await store.applyBatch(
          saveId,
          batch([{ op: 'delete', entity: 'season', id: next.id, version: 5 }], {
            consume_snapshot: true,
          }),
        )

        expect(refused.outcome).toBe('conflict')
        expect(await store.getSnapshot(saveId)).toEqual(snapshot)
      })

      it('refuses a batch that both takes and consumes a snapshot', async () => {
        const { store, saveId, theClub } = await withSave(makeStore)
        const next = season(theClub.id, 2027)

        const result = await store.applyBatch(
          saveId,
          batch([{ op: 'create', entity: 'season', row: next }], {
            snapshot: snapshotFor(theClub, next),
            consume_snapshot: true,
          }),
        )

        expect(result.outcome).toBe('invalid')
      })

      it('refuses a snapshot naming a season the same batch does not create', async () => {
        const { store, loaded, saveId, theClub } = await withSave(makeStore)
        const elsewhere = season(theClub.id, 2027)
        const target = loaded.document.players[0]

        const result = await store.applyBatch(
          saveId,
          batch([{ op: 'update', entity: 'player', row: { ...target, version: 1 } }], {
            snapshot: snapshotFor(theClub, elsewhere),
          }),
        )

        expectOutcome(result, 'invalid')
        expect(result.rejections).toContainEqual(
          expect.objectContaining({ entity: 'snapshot', rule: 'missing_parent' }),
        )
        expect(await store.getSnapshot(saveId)).toBeNull()
      })

      it('refuses a batch that deletes the created season without consuming the snapshot', async () => {
        const { store, saveId, next } = await withSeasonSnapshot(makeStore)

        const result = await store.applyBatch(
          saveId,
          batch([{ op: 'delete', entity: 'season', id: next.id, version: 1 }]),
        )

        expectOutcome(result, 'invalid')
        expect(result.rejections).toContainEqual(expect.objectContaining({ entity: 'snapshot' }))
        expect(await store.getSnapshot(saveId)).not.toBeNull()
      })

      it("refuses a batch that deletes the snapshot's club without consuming it", async () => {
        const { store, saveId, theClub } = await withSeasonSnapshot(makeStore)

        const result = await store.applyBatch(
          saveId,
          batch([{ op: 'delete', entity: 'club', id: theClub.id, version: 1 }]),
        )

        expect(result.outcome).toBe('invalid')
      })

      it('keeps the snapshot when an aged player is deleted', async () => {
        const { store, loaded, saveId, theClub } = await withSave(makeStore)
        const aged = loaded.document.players[0]
        const next = season(theClub.id, 2027)
        await store.applyBatch(
          saveId,
          batch([{ op: 'create', entity: 'season', row: next }], {
            snapshot: snapshotFor(theClub, next, [aged.id]),
          }),
        )

        const result = await store.applyBatch(
          saveId,
          batch([{ op: 'delete', entity: 'player', id: aged.id, version: 1 }]),
        )

        expect(result.outcome).toBe('applied')
        expect(await store.getSnapshot(saveId)).not.toBeNull()
      })
    })

    describe('idempotent replay on batch_id', () => {
      it("replays an applied batch's result instead of conflicting with its own write", async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        const target = loaded.document.players[0]
        const once = batch([
          { op: 'update', entity: 'player', row: { ...target, age: 33, version: 1 } },
          { op: 'create', entity: 'player', row: player(loaded.document.clubs[0].id) },
        ])

        const first = await store.applyBatch(saveId, once)
        const retry = await store.applyBatch(saveId, once)

        expect(retry).toEqual(first)
        const after = await store.loadSave(saveId)
        expect(after.revision).toBe(loaded.revision + 1)
        expect(after.document.players).toHaveLength(3)
      })

      it('does not record a refused batch, so its retry is refused again', async () => {
        const { store, loaded } = await withSave(makeStore)
        const target = loaded.document.players[0]
        const refused = batch([{ op: 'update', entity: 'player', row: { ...target, version: 4 } }])

        await store.applyBatch(loaded.document.save.id, refused)
        const retry = await store.applyBatch(loaded.document.save.id, refused)

        expect(retry.outcome).toBe('conflict')
      })
    })

    describe('deleteSave', () => {
      it("deletes the save and its snapshot at the caller's revision", async () => {
        const { store, saveId, revision } = await withSeasonSnapshot(makeStore)

        const result = await store.deleteSave(saveId, revision)

        expect(result).toEqual({ outcome: 'deleted' })
        expect(await store.listSaves()).toEqual([])
        expect(await store.getSnapshot(saveId)).toBeNull()
        expect(await store.isCurrent(saveId, revision)).toBe(false)
      })

      it('refuses with the current revision when the save moved', async () => {
        const { store, loaded, saveId, target, applyWrites } = await withSave(makeStore)
        await applyWrites([{ op: 'update', entity: 'player', row: { ...target, version: 1 } }])

        const result = await store.deleteSave(saveId, loaded.revision)

        expect(result).toEqual({ outcome: 'conflict', revision: loaded.revision + 1 })
        expect((await store.listSaves()).map((s) => s.id)).toEqual([saveId])
      })

      it('counts a save already gone as deleted', async () => {
        const { store, loaded, saveId } = await withSave(makeStore)
        await store.deleteSave(saveId, loaded.revision)

        expect(await store.deleteSave(saveId, loaded.revision)).toEqual({ outcome: 'deleted' })
      })
    })

    describe('a save that is not there', () => {
      it('rejects loadSave with unavailable', async () => {
        const store = await makeStore()

        await expect(store.loadSave(id())).rejects.toMatchObject({ kind: 'unavailable' })
      })

      it('answers applyBatch with a conflict naming the save as gone', async () => {
        const store = await makeStore()
        const saveId = id()
        const write = batch([
          { op: 'update', entity: 'player', row: { ...player(id()), version: 1 } },
        ])

        expect(await store.applyBatch(saveId, write)).toEqual({
          outcome: 'conflict',
          batch_id: write.batch_id,
          revision: 0,
          rows: [{ reason: 'gone', entity: 'save', id: saveId }],
        })
      })
    })

    describe('setActiveSave', () => {
      it('marks the named save active', async () => {
        const { store, saveId } = await withSave(makeStore)
        await store.setActiveSave(saveId)

        expect(await store.listSaves()).toEqual([
          expect.objectContaining({ id: saveId, is_active: true }),
        ])
      })
    })
  })
}
