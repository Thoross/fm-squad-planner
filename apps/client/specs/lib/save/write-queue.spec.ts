// The write queue over a store the test answers by hand (ADR 0002 §4): one
// batch in flight, built at dispatch time, held after `unavailable`, and a
// reload after anything that loses the change.
import { StorageError, type SaveBundle, type Snapshot } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it, vi } from 'vite-plus/test'
import {
  WriteQueue,
  applyEdits,
  checkEdits,
  rowIn,
  type Edit,
  type QueueHost,
} from '#lib/save/write-queue.ts'
import { batch, season, snapshotFor } from '../storage/testing/fixtures'
import { appliedFor, scriptedStore, type Sent } from './testing/scripted-store'
import { newSave } from '#specs/fixtures/newSave.ts'
import { player } from '#specs/fixtures/utils.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'

/** `save` as a store hands it back: every row at version 1. */
function stored(save: SaveBundle): SaveBundle {
  const stamp = <T extends object>(rows: T[]) => rows.map((row) => ({ ...row, version: 1 }))
  return {
    ...save,
    save: { ...save.save, version: 1 },
    clubs: stamp(save.clubs),
    seasons: stamp(save.seasons),
    players: stamp(save.players),
  }
}

/** The queue with a host that keeps the save as the active save would. */
function harness(doc: SaveBundle = stored(newSave())) {
  const store = scriptedStore()
  const state = {
    doc,
    revision: 0,
    statuses: [] as string[],
    snapshot: null as Snapshot | null,
  }
  const host = {
    document: () => structuredClone(state.doc),
    revision: () => state.revision,
    stamp: vi.fn((versions, revision) => {
      for (const { entity, id, version } of versions) {
        const row = rowIn(state.doc, entity, id) as { version?: number } | undefined
        if (row !== undefined) {
          row.version = version
        }
      }
      state.revision = revision
    }),
    reload: vi.fn(() => Promise.resolve()),
    replayed: vi.fn(() => Promise.resolve()),
    outdated: vi.fn(),
    status: (status) => state.statuses.push(status),
    snapshot: () => state.snapshot,
    snapshotChanged: vi.fn((snapshot: Snapshot | null) => (state.snapshot = snapshot)),
  } satisfies QueueHost
  const queue = new WriteQueue(store, doc.save.id, host)
  const act = (edits: Edit[]) => {
    const before = structuredClone(state.doc)
    state.doc = applyEdits(before, edits)
    queue.enqueue(before, edits)
  }
  return { store, state, host, queue, act, clubId: doc.clubs[0].id }
}

async function applySent(sent: Sent, revision: number) {
  sent.resolve(appliedFor(sent.batch, revision))
  await flushPromises()
}

describe('the write queue', () => {
  it('sends a user action as one batch, built when it is sent', async () => {
    const { store, act, clubId, queue } = harness()
    const added = player(clubId, 'Cole Carter')

    act([{ op: 'create', entity: 'player', row: added, positions: ['ST'] }])

    expect(store.sent).toHaveLength(1)
    expect(store.sent[0].batch.writes).toEqual([
      { op: 'create', entity: 'player', row: added, positions: ['ST'] },
    ])
    expect(queue.busy).toBe(true)
  })

  it('keeps one batch in flight, and edits made meanwhile join the next', async () => {
    const { store, act, clubId, state } = harness()
    const first = player(clubId, 'First')
    const second = player(clubId, 'Second')
    const third = player(clubId, 'Third')

    act([{ op: 'create', entity: 'player', row: first }])
    act([{ op: 'create', entity: 'player', row: second }])
    act([{ op: 'create', entity: 'player', row: third }])
    expect(store.sent).toHaveLength(1)

    await applySent(store.sent[0], 1)

    expect(store.sent).toHaveLength(2)
    expect(store.sent[1].batch.writes.map((w) => w.op === 'create' && w.row.id)).toEqual([
      second.id,
      third.id,
    ])
    expect(state.statuses).toEqual(['saving', 'saving'])
  })

  it('carries the version the previous result returned', async () => {
    const { store, act, clubId, state } = harness()
    const added = player(clubId, 'Dan Dean')

    act([{ op: 'create', entity: 'player', row: added }])
    act([{ op: 'update', entity: 'player', row: { ...added, age: 30 } }])
    await applySent(store.sent[0], 1)

    expect(store.sent[1].batch.writes).toEqual([
      { op: 'update', entity: 'player', row: { ...added, age: 30, version: 1 } },
    ])
    expect(state.doc.players.find((p) => p.id === added.id)?.version).toBe(1)
  })

  it('folds later edits to a queued row into its one write', async () => {
    const { store, act, clubId, state } = harness()
    const blocker = player(clubId, 'Blocker')
    const added = player(clubId, 'Eli Ernst')
    const [existing] = state.doc.players

    act([{ op: 'create', entity: 'player', row: blocker }])
    act([{ op: 'create', entity: 'player', row: added, positions: ['GK'] }])
    act([{ op: 'update', entity: 'player', row: { ...added, age: 19 } }])
    act([{ op: 'update', entity: 'player', row: { ...added, age: 20 }, positions: ['DC'] }])
    act([{ op: 'update', entity: 'player', row: { ...existing, age: 31 } }])
    act([{ op: 'update', entity: 'player', row: { ...existing, age: 32 } }])
    await applySent(store.sent[0], 1)

    expect(store.sent[1].batch.writes).toEqual([
      { op: 'create', entity: 'player', row: { ...added, age: 20 }, positions: ['DC'] },
      { op: 'update', entity: 'player', row: { ...existing, age: 32, version: 1 } },
    ])
  })

  it('sends nothing for a row created and deleted before it was sent', async () => {
    const { store, act, clubId, queue } = harness()
    const added = player(clubId, 'Gone Soon')

    act([
      { op: 'create', entity: 'player', row: added },
      { op: 'delete', entity: 'player', id: added.id },
    ])

    expect(store.sent).toHaveLength(0)
    await expect(queue.settled()).resolves.toBeUndefined()
    expect(queue.busy).toBe(false)
  })

  it('deletes a stored row at the version it had, after its queued update', async () => {
    const { store, act, clubId, state } = harness()
    const blocker = player(clubId, 'Blocker')
    const [existing] = state.doc.players

    act([{ op: 'create', entity: 'player', row: blocker }])
    act([{ op: 'update', entity: 'player', row: { ...existing, age: 40 } }])
    act([{ op: 'delete', entity: 'player', id: existing.id }])
    await applySent(store.sent[0], 1)

    expect(store.sent[1].batch.writes).toEqual([
      { op: 'delete', entity: 'player', id: existing.id, version: 1 },
    ])
  })

  it('learns the version of a row deleted while its create was in flight', async () => {
    const { store, act, clubId } = harness()
    const added = player(clubId, 'In Flight')

    act([{ op: 'create', entity: 'player', row: added }])
    act([{ op: 'delete', entity: 'player', id: added.id }])
    await applySent(store.sent[0], 1)

    expect(store.sent[1].batch.writes).toEqual([
      { op: 'delete', entity: 'player', id: added.id, version: 1 },
    ])
  })

  it('drops a delete whose create never applied', async () => {
    const { store, act, clubId, queue } = harness()
    const added = player(clubId, 'Never Stored')

    act([{ op: 'create', entity: 'player', row: added }])
    act([{ op: 'delete', entity: 'player', id: added.id }])
    store.sent[0].resolve({ ...appliedFor(store.sent[0].batch, 1), versions: [] })
    await flushPromises()

    expect(store.sent).toHaveLength(1)
    await queue.settled()
  })

  it("leaves a queued row out once a delete's cascade took it", async () => {
    const { store, act, state } = harness()
    const club = state.doc.clubs[0]
    const [existing] = state.doc.players

    act([{ op: 'update', entity: 'save', row: { ...state.doc.save, manager_name: 'Busy' } }])
    act([{ op: 'update', entity: 'player', row: { ...existing, age: 33 } }])
    act([{ op: 'delete', entity: 'club', id: club.id }])
    await applySent(store.sent[0], 1)

    expect(store.sent[1].batch.writes).toEqual([
      { op: 'delete', entity: 'club', id: club.id, version: 1 },
    ])
  })

  describe('once a batch applies', () => {
    it('stamps the new versions and revision', async () => {
      const { store, act, clubId, host, state } = harness()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])
      const result = appliedFor(store.sent[0].batch, 1)

      store.sent[0].resolve(result)
      await flushPromises()

      expect(host.stamp).toHaveBeenCalledWith(result.versions, 1)
      expect(host.reload).not.toHaveBeenCalled()
      expect(state.statuses.at(-1)).toBe('idle')
    })

    it('reloads once idle when another tab wrote in between', async () => {
      const { store, act, clubId, host } = harness()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])

      await applySent(store.sent[0], 5)

      expect(host.reload).toHaveBeenCalledWith('stale', false)
    })

    it("reloads once idle after a delete, whose cascade bumped versions it doesn't name", async () => {
      const { store, act, state, host } = harness()
      act([{ op: 'delete', entity: 'player', id: state.doc.players[0].id }])

      await applySent(store.sent[0], 1)

      expect(host.reload).toHaveBeenCalledWith('stale', false)
    })
  })

  describe('a batch built above the queue', () => {
    it('is sent as it is, ahead of edits made while it is in flight', async () => {
      const { store, act, clubId, queue, state } = harness()
      const built = batch([{ op: 'create', entity: 'season', row: season(clubId, 2027) }])

      queue.send(built)
      act([{ op: 'create', entity: 'player', row: player(clubId) }])

      expect(store.sent.map((s) => s.batch)).toEqual([built])
      expect(queue.busy).toBe(true)
      store.sent[0].resolve(appliedFor(built, 1))
      await flushPromises()
      expect(store.sent).toHaveLength(2)
      expect(store.sent[1].batch.writes[0].entity).toBe('player')
      expect(state.statuses.at(-1)).toBe('saving')
    })

    it('waits for the batch in flight', async () => {
      const { store, act, clubId, queue } = harness()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])
      const built = batch([{ op: 'create', entity: 'season', row: season(clubId, 2027) }])

      queue.send(built)

      expect(store.sent).toHaveLength(1)
      await applySent(store.sent[0], 1)
      expect(store.sent[1].batch).toBe(built)
    })

    it('stores its snapshot once applied, and consumes it the same way', async () => {
      const { store, clubId, queue, host, state } = harness()
      const created = season(clubId, 2027)
      const snapshot = snapshotFor(state.doc.clubs[0], created)

      queue.send(batch([{ op: 'create', entity: 'season', row: created }], { snapshot }))
      expect(host.snapshotChanged).not.toHaveBeenCalled()
      await applySent(store.sent[0], 1)
      expect(state.snapshot).toEqual(snapshot)

      queue.send(batch([], { consume_snapshot: true }))
      await applySent(store.sent[1], 2)
      expect(state.snapshot).toBeNull()
    })

    it('is dropped with everything queued when it is lost', async () => {
      const { store, clubId, queue, host } = harness()
      queue.send(batch([{ op: 'create', entity: 'season', row: season(clubId, 2027) }]))
      queue.send(batch([{ op: 'create', entity: 'season', row: season(clubId, 2028) }]))

      store.sent[0].resolve({
        outcome: 'invalid',
        batch_id: store.sent[0].batch.batch_id,
        rejections: [],
      })
      await flushPromises()

      expect(host.reload).toHaveBeenCalledWith('invalid', false)
      expect(store.sent).toHaveLength(1)
      expect(host.snapshotChanged).not.toHaveBeenCalled()
    })
  })

  describe('an edit that makes the undo moot', () => {
    it.each(['season', 'club'] as const)(
      'consumes the snapshot when it deletes its %s',
      async (entity) => {
        const { store, act, clubId, state } = harness()
        const created = { ...season(clubId, 2027), version: 1 }
        state.doc.seasons.push(created)
        state.snapshot = snapshotFor(state.doc.clubs[0], created)

        act([{ op: 'delete', entity, id: entity === 'season' ? created.id : clubId }])

        expect(store.sent[0].batch.consume_snapshot).toBe(true)
        await applySent(store.sent[0], 1)
        expect(state.snapshot).toBeNull()
      },
    )

    it('leaves the snapshot for any other delete, or with no snapshot at all', async () => {
      const { store, act, clubId, state } = harness()
      act([{ op: 'delete', entity: 'player', id: state.doc.players[0].id }])
      expect(store.sent[0].batch.consume_snapshot).toBeUndefined()
      await applySent(store.sent[0], 1)

      state.snapshot = snapshotFor(state.doc.clubs[0], season(clubId, 2027))
      act([{ op: 'delete', entity: 'player', id: state.doc.players[0].id }])
      expect(store.sent[1].batch.consume_snapshot).toBeUndefined()
    })
  })

  it.each(['conflict', 'invalid'] as const)(
    'drops what is queued and reloads after %s',
    async (outcome) => {
      const { store, act, clubId, host, queue } = harness()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])
      act([{ op: 'create', entity: 'player', row: player(clubId) }])
      const { batch } = store.sent[0]

      store.sent[0].resolve(
        outcome === 'conflict'
          ? { outcome, batch_id: batch.batch_id, revision: 3, rows: [] }
          : { outcome, batch_id: batch.batch_id, rejections: [] },
      )
      await flushPromises()

      expect(host.reload).toHaveBeenCalledWith(outcome, false)
      expect(store.sent).toHaveLength(1)
      expect(queue.busy).toBe(false)
    },
  )

  it('drops what is queued and reloads when storage is full', async () => {
    const { store, act, clubId, host, queue } = harness()
    act([{ op: 'create', entity: 'player', row: player(clubId) }])

    store.sent[0].reject(new StorageError('full', 'full'))
    await flushPromises()

    expect(host.reload).toHaveBeenCalledWith('full', false)
    expect(queue.busy).toBe(false)
  })

  describe('after unavailable', () => {
    it('holds: nothing behind the batch is sent until it is', async () => {
      const { store, act, clubId, state, queue } = harness()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])

      store.sent[0].reject(new StorageError('unavailable', 'down'))
      await flushPromises()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])

      expect(store.sent).toHaveLength(1)
      expect(state.statuses.at(-1)).toBe('held')
      expect(queue.busy).toBe(true)
      await expect(queue.settled()).resolves.toBeUndefined()
    })

    it('does nothing on retry when nothing is held', () => {
      const { store, queue } = harness()

      queue.retry()

      expect(store.sent).toHaveLength(0)
    })

    it('resends the held batch, then what queued behind it', async () => {
      const { store, act, clubId, queue } = harness()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])
      store.sent[0].reject(new StorageError('unavailable', 'down'))
      await flushPromises()
      const later = player(clubId, 'Later')
      act([{ op: 'create', entity: 'player', row: later }])

      queue.retry()
      expect(store.sent[1].batch).toBe(store.sent[0].batch)
      await applySent(store.sent[1], 1)

      expect(store.sent[2].batch.writes).toEqual([{ op: 'create', entity: 'player', row: later }])
    })

    it('holds after any other failure too', async () => {
      const { store, act, clubId, state } = harness()
      act([{ op: 'create', entity: 'player', row: player(clubId) }])

      store.sent[0].reject(new Error('a bug'))
      await flushPromises()

      expect(state.statuses.at(-1)).toBe('held')
    })
  })

  it('holds and reports outdated, dropping nothing', async () => {
    const { store, act, clubId, host, state } = harness()
    act([{ op: 'create', entity: 'player', row: player(clubId) }])

    store.sent[0].reject(new StorageError('outdated', 'newer'))
    await flushPromises()

    expect(host.outdated).toHaveBeenCalled()
    expect(host.reload).not.toHaveBeenCalled()
    expect(state.statuses.at(-1)).toBe('held')
  })

  describe('counting what is unsent', () => {
    it('counts a row once, however often and wherever it is waiting', async () => {
      const { store, state, act, clubId, queue } = harness()
      const [first, second] = [player(clubId), player(clubId)]
      expect(queue.unsent).toBe(0)

      act([{ op: 'create', entity: 'player', row: first }])
      act([{ op: 'update', entity: 'player', row: { ...first, name: 'Changed' } }])
      act([{ op: 'create', entity: 'player', row: second }])
      expect(queue.unsent).toBe(2)

      store.sent[0].reject(new StorageError('unavailable', 'offline'))
      await flushPromises()
      expect(queue.unsent).toBe(2)
      act([{ op: 'delete', entity: 'player', id: state.doc.players.at(-1)!.id }])
      expect(queue.unsent).toBe(1)
    })

    it('counts an Advance Season or its undo as one, waiting, in flight or held', async () => {
      const { store, act, clubId, queue } = harness()
      const writes = (year: number) =>
        batch([
          { op: 'create', entity: 'season', row: season(clubId, year) },
          { op: 'create', entity: 'season', row: season(clubId, year + 1) },
        ])
      queue.send(writes(2027))
      expect(queue.unsent).toBe(1)
      queue.send(writes(2030))
      act([{ op: 'create', entity: 'player', row: player(clubId) }])
      expect(queue.unsent).toBe(3)

      store.sent[0].reject(new StorageError('unavailable', 'offline'))
      await flushPromises()
      expect(queue.unsent).toBe(3)
    })

    it('counts a delete on its way', () => {
      const { store, state, act, queue } = harness()
      act([{ op: 'delete', entity: 'player', id: state.doc.players[0].id }])

      expect(store.sent[0].batch.writes).toMatchObject([{ op: 'delete' }])
      expect(queue.unsent).toBe(1)
    })

    it('counts a delete, and not the queued row its cascade took', () => {
      const { state, act, queue } = harness()
      const club = state.doc.clubs[0]
      const [existing] = state.doc.players
      act([{ op: 'update', entity: 'save', row: { ...state.doc.save, manager_name: 'Busy' } }])
      act([{ op: 'update', entity: 'player', row: { ...existing, age: 33 } }])
      expect(queue.unsent).toBe(2)

      act([{ op: 'delete', entity: 'club', id: club.id }])

      expect(queue.unsent).toBe(2)
    })
  })

  it('settles at once when there is nothing to do, and after the last write otherwise', async () => {
    const { store, act, clubId, queue } = harness()
    await expect(queue.settled()).resolves.toBeUndefined()

    act([{ op: 'create', entity: 'player', row: player(clubId) }])
    let settled = false
    void queue.settled().then(() => (settled = true))
    await flushPromises()
    expect(settled).toBe(false)

    await applySent(store.sent[0], 1)
    expect(settled).toBe(true)
  })
})

describe('applyEdits', () => {
  it('applies edits without stamping, keeping the version a row was loaded with', () => {
    const save = stored(newSave())
    const [existing] = save.players
    const added = player(save.clubs[0].id, 'New')

    const after = applyEdits(save, [
      { op: 'update', entity: 'save', row: { ...save.save, manager_name: 'Renamed' } },
      { op: 'update', entity: 'player', row: { ...existing, age: 25, version: 99 } as never },
      { op: 'create', entity: 'player', row: added, positions: ['AMC'] },
      { op: 'update', entity: 'player', row: { ...added, age: 18 } },
    ])

    expect(after.save).toEqual({ ...save.save, manager_name: 'Renamed' })
    expect(after.players.find((p) => p.id === existing.id)).toEqual({ ...existing, age: 25 })
    expect(after.players.find((p) => p.id === added.id)).toEqual({ ...added, age: 18 })
    expect(after.player_positions).toEqual([{ player_id: added.id, slot_code: 'AMC' }])
    expect(save.save.manager_name).toBe('Test Manager')
  })

  it("deletes with the cascades, leaving the pointer row's version alone", () => {
    const save = stored(newSave())

    const after = applyEdits(save, [{ op: 'delete', entity: 'season', id: save.seasons[0].id }])

    expect(after.seasons).toEqual([])
    expect(after.clubs[0]).toEqual({ ...save.clubs[0], active_season_id: null })
  })
})

describe('checkEdits', () => {
  it('passes a valid action', () => {
    const save = stored(newSave())
    const added = player(save.clubs[0].id)

    expect(
      checkEdits(save, [
        { op: 'create', entity: 'player', row: added },
        { op: 'update', entity: 'player', row: { ...save.players[0], age: 22 } },
        { op: 'delete', entity: 'player', id: save.players[1].id },
      ]),
    ).toEqual([])
  })

  it('refuses what the batch alone breaks (Group A)', () => {
    const save = stored(newSave())

    const rejections = checkEdits(save, [
      { op: 'update', entity: 'player', row: { ...save.players[0], age: 3 } },
    ])

    expect(rejections).not.toEqual([])
  })

  it('refuses what the save as it would be breaks (Group B)', () => {
    const save = stored(newSave())
    const stray = player(crypto.randomUUID(), 'Stray')

    expect(checkEdits(save, [{ op: 'create', entity: 'player', row: stray }])).not.toEqual([])
  })

  it('treats an edit to a row not yet stored as its create, and skips its delete', () => {
    const save = newSave()
    const [unstored] = save.players

    expect(
      checkEdits(save, [
        { op: 'update', entity: 'player', row: { ...unstored, age: 21 } },
        { op: 'delete', entity: 'player', id: save.players[1].id },
      ]),
    ).toEqual([])
  })
})

it('passes deleting a row not yet stored, which writes nothing', () => {
  const save = newSave()

  expect(checkEdits(save, [{ op: 'delete', entity: 'player', id: save.players[0].id }])).toEqual([])
})

describe('rowIn', () => {
  it('finds the save only by its own id', () => {
    const save = newSave()

    expect(rowIn(save, 'save', save.save.id)).toBe(save.save)
    expect(rowIn(save, 'save', crypto.randomUUID())).toBeUndefined()
  })
})

it('deletes a row at the version its own change in flight gave it', async () => {
  const doc = stored(newSave())
  const existing = { ...player(doc.clubs[0].id, 'Cole Carter'), version: 1 }
  const { store, act } = harness({ ...doc, players: [...doc.players, existing] })
  act([{ op: 'update', entity: 'player', row: { ...existing, name: 'Cole C.' } }])
  act([{ op: 'delete', entity: 'player', id: existing.id }])

  await applySent(store.sent[0], 1)

  expect(store.sent[1].batch.writes).toEqual([
    { op: 'delete', entity: 'player', id: existing.id, version: 2 },
  ])
})

describe('what an ended session leaves unsent', () => {
  const renamed = (doc: SaveBundle, name: string): Edit => ({
    op: 'update',
    entity: 'save',
    row: { ...doc.save, name },
  })
  const over = () => new StorageError('unauthenticated', 'the session is over')

  it('is nothing once everything is stored', async () => {
    const { store, act, state, queue } = harness()
    expect(queue.unsentWrites()).toBeNull()
    act([renamed(state.doc, 'Road to Europe')])
    await applySent(store.sent[0], 1)

    expect(queue.unsentWrites()).toBeNull()
  })

  it.each(['in flight', 'held'])('holds the batch %s, and later rows', async (where) => {
    const { store, act, state, clubId, queue } = harness()
    const added = player(clubId, 'Cole Carter')
    act([{ op: 'create', entity: 'player', row: added }])
    act([{ op: 'delete', entity: 'player', id: added.id }])
    act([renamed(state.doc, 'Road to Europe')])
    const undone = batch([])
    queue.send(undone)
    if (where === 'held') {
      store.sent[0].reject(over())
      await flushPromises()
    }

    const unsent = queue.unsentWrites()!
    expect(unsent.in_flight).toEqual(store.sent[0].batch)
    expect(unsent.waiting).toEqual([undone])
    expect(unsent.queued.map((b) => b.writes)).toEqual([
      [
        { op: 'delete', entity: 'player', id: added.id, version: 1 },
        {
          op: 'update',
          entity: 'save',
          row: { ...state.doc.save, name: 'Road to Europe', version: 1 },
        },
      ],
    ])
    // Looking takes nothing away.
    expect(queue.unsentWrites()?.in_flight).toEqual(unsent.in_flight)
    expect(queue.unsent).toBe(3)
  })

  it('drops the undo that a stashed delete would leave with nothing to undo', () => {
    const { act, state, clubId, queue } = harness()
    const next = season(clubId, 2027)
    queue.send(
      batch([{ op: 'create', entity: 'season', row: next }], {
        snapshot: snapshotFor(state.doc.clubs[0], next),
      }),
    )
    act([{ op: 'delete', entity: 'season', id: next.id }])

    expect(queue.unsentWrites()?.queued).toMatchObject([{ consume_snapshot: true }])
  })
})

describe('replaying a stash', () => {
  /** A rename in flight, a whole batch behind it, then a second rename and a new row's edit. */
  const stash = (doc: SaveBundle) => {
    const added = player(doc.clubs[0].id, 'Cole Carter')
    const save = (name: string) =>
      ({ op: 'update', entity: 'save', row: { ...doc.save, name, version: 1 } }) as const
    return {
      added,
      in_flight: batch([save('First'), { op: 'create', entity: 'player', row: added }]),
      waiting: [batch([{ op: 'create', entity: 'season', row: season(doc.clubs[0].id, 2030) }])],
      queued: [
        batch([
          save('Second'),
          { op: 'create', entity: 'player', row: { ...added, name: 'Cole C.' } },
          { op: 'update', entity: 'club', row: { ...doc.clubs[0], version: 1 } },
        ]),
        batch([{ op: 'delete', entity: 'player', id: added.id, version: 1 }]),
      ],
    }
  }

  it('goes in order, each queued row at the version an earlier batch returned', async () => {
    const { store, host, queue, state } = harness()
    const { added, ...unsent } = stash(state.doc)

    queue.replay(unsent)
    // The save, the player and the club; the waiting batch is one change.
    expect(queue.unsent).toBe(4)
    await applySent(store.sent[0], 1)
    await applySent(store.sent[1], 2)
    await applySent(store.sent[2], 3)
    expect(host.replayed).not.toHaveBeenCalled()
    await applySent(store.sent[3], 4)

    const sent = store.sent.map((s) => s.batch)
    expect(sent[0]).toBe(unsent.in_flight)
    expect(sent[1]).toBe(unsent.waiting[0])
    // Its key is the stash's own, so a replay cut short can go again.
    expect(sent[2].batch_id).toBe(unsent.queued[0].batch_id)
    expect(sent[2].writes).toMatchObject([
      { op: 'update', row: { name: 'Second', version: 2 } },
      { op: 'update', row: { id: added.id, name: 'Cole C.', version: 1 } },
      { op: 'update', entity: 'club', row: { version: 1 } },
    ])
    expect(sent[3].writes).toEqual([{ op: 'delete', entity: 'player', id: added.id, version: 2 }])
    expect(host.replayed).toHaveBeenCalledOnce()
    expect(host.reload).toHaveBeenCalledExactlyOnceWith('stale', false)
    expect(queue.busy).toBe(false)
  })

  it('goes ahead of an edit made meanwhile, which waits for the stash to be dropped', async () => {
    const { store, host, queue, state, act, clubId } = harness()
    let dropped!: () => void
    host.replayed.mockReturnValue(new Promise((resolve) => (dropped = resolve)))
    queue.replay({ in_flight: null, waiting: [], queued: [stash(state.doc).queued[1]] })
    await applySent(store.sent[0], 1)
    act([{ op: 'create', entity: 'player', row: player(clubId, 'Later') }])
    expect(store.sent).toHaveLength(1)

    dropped()
    await flushPromises()

    expect(store.sent[1].batch.writes).toMatchObject([{ row: { name: 'Later' } }])
  })

  it.each(['conflict', 'invalid', 'full', 'a refusal nothing can fix'] as const)(
    'drops the rest of it after %s',
    async (how) => {
      const { store, host, queue, state } = harness()
      queue.replay(stash(state.doc))
      const [{ batch: sent, resolve, reject }] = store.sent
      if (how === 'conflict') {
        resolve({ outcome: how, batch_id: sent.batch_id, revision: 9, rows: [] })
      } else if (how === 'invalid') {
        resolve({ outcome: how, batch_id: sent.batch_id, rejections: [] })
      } else {
        reject(how === 'full' ? new StorageError(how, how) : new Error('malformed'))
      }
      await flushPromises()

      expect(host.replayed).toHaveBeenCalledOnce()
      expect(host.reload).toHaveBeenCalledExactlyOnceWith(
        how.startsWith('a ') ? 'invalid' : how,
        true,
      )
      expect(store.sent).toHaveLength(1)
      expect(queue.busy).toBe(false)
    },
  )

  it('drops nothing when it can’t be sent, and Retry carries on', async () => {
    const { store, host, queue, state } = harness()
    queue.replay(stash(state.doc))
    store.sent[0].reject(new StorageError('unavailable', 'offline'))
    await flushPromises()

    expect(host.replayed).not.toHaveBeenCalled()
    expect(queue.busy).toBe(true)
    queue.retry()

    expect(store.sent[1].batch).toBe(store.sent[0].batch)
  })

  it('hands over the rest when the session ends again, with what was done since', async () => {
    const { store, queue, state, act, clubId } = harness()
    const { added, ...unsent } = stash(state.doc)
    queue.replay(unsent)
    await applySent(store.sent[0], 1)
    store.sent[1].reject(new StorageError('unauthenticated', 'over'))
    await flushPromises()
    const whole = batch([])
    queue.send(whole)
    act([{ op: 'create', entity: 'player', row: player(clubId, 'Later') }])

    const left = queue.unsentWrites()!

    expect(left.in_flight).toBe(unsent.waiting[0])
    expect(left.waiting).toEqual([])
    expect(left.queued).toHaveLength(4)
    // Over what the first batch returned, which the next replay won't hear of.
    expect(left.queued[0].writes).toMatchObject([
      { row: { version: 2 } },
      { op: 'update', row: { id: added.id, version: 1 } },
      { row: { version: 1 } },
    ])
    expect(left.queued[2]).toBe(whole)
    expect(left.queued[3].writes).toMatchObject([{ row: { name: 'Later' } }])
  })

  it('counts an Advance Season in flight as one change', () => {
    const { queue, state, clubId } = harness()
    const next = season(clubId, 2027)
    const advance = batch(
      [
        { op: 'create', entity: 'season', row: next },
        { op: 'create', entity: 'player', row: player(clubId, 'Someone') },
      ],
      { snapshot: snapshotFor(state.doc.clubs[0], next) },
    )
    queue.replay({ in_flight: advance, waiting: [], queued: [] })

    expect(queue.unsent).toBe(1)
  })
})
