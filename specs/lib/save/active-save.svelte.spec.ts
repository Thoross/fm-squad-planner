// The active save over the real local store in Chromium, with a scripted
// store for the failures IndexedDB can't be made to produce on demand.
import {
  StorageError,
  type LoadedSave,
  type SaveBundle,
  type SaveSummary,
} from '@thoross/fm-squad-planner-shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { place } from '#lib/depth-chart/operations.ts'
import { addFormation, positionsOf } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { ActiveSave, createActiveSave } from '#lib/save/active-save.svelte.ts'
import { applyEdits } from '#lib/save/write-queue.ts'
import { advanceDefaults, advanceSeason } from '#lib/season/advance.ts'
import { undoAdvance } from '#lib/season/undo.ts'
import { openLocalStore, type LocalStore } from '#lib/storage/local.ts'
import { selectStore } from '#lib/storage/selector.ts'
import { fullSave, id, newSave, player } from '../storage/testing/fixtures'
import { appliedFor, flush, scriptedStore, type ScriptedStore } from './testing/scripted-store'

const opened: LocalStore[] = []

afterEach(() => {
  for (const store of opened.splice(0)) {
    store.close()
  }
})

/** An active save over a database of its own, or over `name` to share one like a second tab. */
function onLocal(name = `fmsp-active-${id()}`): { save: ActiveSave; name: string } {
  const save = createActiveSave({
    select: () =>
      selectStore(async () => {
        const store = await openLocalStore({ name })
        opened.push(store)
        return store
      }),
  })
  return { save, name }
}

/** An active save that has created `bundle` and loaded it. */
async function created(bundle: SaveBundle = newSave(), name?: string) {
  const local = onLocal(name)
  expect(await local.save.createSave(bundle)).toEqual({ ok: true })
  return { ...local, bundle }
}

/** An active save over a scripted store, already holding `bundle` at revision 0. */
async function onScripted(bundle: SaveBundle = stamped(newSave())) {
  const store: ScriptedStore = scriptedStore()
  const loaded: LoadedSave = { revision: 0, document: bundle }
  vi.mocked(store.loadSave).mockImplementation(() => Promise.resolve(structuredClone(loaded)))
  const save = createActiveSave({
    select: () => Promise.resolve({ mode: 'local', store, saveId: bundle.save.id }),
  })
  await save.boot()
  return { save, store, bundle }
}

function stamped(save: SaveBundle): SaveBundle {
  return {
    ...save,
    save: { ...save.save, version: 1 },
    clubs: save.clubs.map((c) => ({ ...c, version: 1 })),
    seasons: save.seasons.map((s) => ({ ...s, version: 1 })),
    players: save.players.map((p) => ({ ...p, version: 1 })),
  }
}

describe('booting', () => {
  it('goes to empty with no save', async () => {
    const { save } = onLocal()

    await save.boot()

    expect(save.status).toBe('empty')
    expect(save.mode).toBe('local')
    expect(save.current).toBeNull()
  })

  it('boots once however often it is asked', async () => {
    const select = vi.fn(() => Promise.reject(new StorageError('unavailable', 'blocked')))
    const save = createActiveSave({ select })

    await Promise.all([save.boot(), save.boot()])

    expect(select).toHaveBeenCalledTimes(1)
  })

  it('opens the stored save, deriving the active club, season and formation', async () => {
    const bundle = fullSave()
    const { name } = await created(bundle)
    const { save } = onLocal(name)

    await save.boot()

    expect(save.status).toBe('ready')
    expect(save.current?.document.save.id).toBe(bundle.save.id)
    expect(save.activeClub?.id).toBe(bundle.clubs[0].id)
    expect(save.activeSeason?.id).toBe(bundle.clubs[0].active_season_id)
    expect(save.activeFormation?.id).toBe(bundle.clubs[0].active_formation_id)
  })

  it('derives nothing before a save is loaded', () => {
    const { save } = onLocal()

    expect([
      save.activeClub,
      save.activeSeason,
      save.activeFormation,
      save.registration,
      save.squadStats,
    ]).toEqual([null, null, null, null, null])
    expect(save.depthRisk).toEqual([])
  })

  it("describes the active club's squad, as it changes", async () => {
    const bundle = stamped(newSave())
    const club = bundle.clubs[0]!
    const other = { ...club, id: id(), name: 'Other Club', active_season_id: null }
    const elsewhere = { ...player(other.id, 'At Another Club'), version: 1 }
    const { save } = await onScripted({
      ...bundle,
      clubs: [...bundle.clubs, other],
      players: [...bundle.players, elsewhere],
    })

    expect(save.squadStats?.headcount.total).toBe(2)

    const youngster = {
      ...player(club.id, 'Third'),
      age: 17,
      current_ability_scale: 'youth' as const,
    }
    expect(save.edit([{ op: 'create', entity: 'player', row: youngster }])).toEqual({ ok: true })
    expect(save.squadStats?.headcount).toMatchObject({ total: 3, youth: 1 })
    expect(save.squadStats?.age.profile[0]).toEqual({ age: 17, first_team: 0, youth: 1 })
  })

  it("measures the active club's players against the active season, as they change", async () => {
    const bundle = stamped(newSave())
    const club = bundle.clubs[0]!
    const other = { ...club, id: id(), name: 'Other Club', active_season_id: null }
    const elsewhere = { ...player(other.id, 'At Another Club'), version: 1 }
    const { save } = await onScripted({
      ...bundle,
      clubs: [...bundle.clubs, other],
      seasons: bundle.seasons.map((s) => ({ ...s, squad_max: 2 })),
      players: [...bundle.players, elsewhere],
    })

    expect(save.registration?.registered).toEqual(bundle.players.map((p) => p.id))
    expect(save.registration?.squad).toMatchObject({ count: 2, limit: 2, status: 'at' })

    const added = save.edit([{ op: 'create', entity: 'player', row: player(club.id, 'Third') }])
    expect(added).toEqual({ ok: true })
    expect(save.registration?.squad).toMatchObject({ count: 3, status: 'over' })
  })

  it('finds depth risk in the active formation, as the chart changes', async () => {
    const plain = stamped(newSave())
    const bundle = applyEdits(
      plain,
      addFormation(plain, plain.clubs[0], '4-2-3-1', PRESETS[1].slots),
    )
    const { save } = await onScripted(bundle)
    const formationId = save.activeFormation!.id
    const gk = positionsOf(bundle, formationId)[0]

    expect(save.depthRisk).toHaveLength(11)
    expect(save.depthRisk[0]).toMatchObject({ formation_position_id: gk.id, kind: 'no_players' })

    const keeper = save.current!.document.players[0]
    const placed = place(save.current!.document, formationId, gk.id, keeper.id, 1)
    expect(save.edit(placed.edits)).toEqual({ ok: true })
    expect(save.depthRisk[0]).toMatchObject({
      formation_position_id: gk.id,
      kind: 'no_backup',
      player_id: keeper.id,
    })
  })

  it('finds no depth risk without an active formation', async () => {
    const { save } = await onScripted()

    expect(save.activeFormation).toBeNull()
    expect(save.depthRisk).toEqual([])
  })

  it('measures nothing when the active club has no active season', async () => {
    const bundle = stamped(newSave())
    const { save } = await onScripted({
      ...bundle,
      clubs: bundle.clubs.map((c) => ({ ...c, active_season_id: null })),
    })

    expect(save.activeClub).not.toBeNull()
    expect(save.registration).toBeNull()
  })

  it.each([
    ['unavailable', 'blocked'],
    ['outdated', 'outdated'],
  ] as const)('reads %s storage as %s', async (kind, status) => {
    const save = createActiveSave({ select: () => Promise.reject(new StorageError(kind, kind)) })

    await save.boot()

    expect(save.status).toBe(status)
  })

  it('reads a save newer than the code as outdated', async () => {
    const store = scriptedStore()
    vi.mocked(store.loadSave).mockRejectedValue(new StorageError('outdated', 'newer'))
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: id() }),
    })

    await save.boot()

    expect(save.status).toBe('outdated')
  })

  it('selects over the app database by default', async () => {
    const save = createActiveSave()

    await save.boot()

    expect(save.mode).toBe('local')
  })
})

describe('createSave', () => {
  it('stores the save and loads it', async () => {
    const { save, bundle } = await created()

    expect(save.status).toBe('ready')
    expect(save.current).toMatchObject({ revision: 0, document: { save: { id: bundle.save.id } } })
    expect(save.activeClub?.name).toBe('Test United')
  })

  it('passes on what the store refuses', async () => {
    const { save } = onLocal()
    const bundle = newSave()

    const result = await save.createSave({ ...bundle, save: { ...bundle.save, manager_name: '' } })

    expect(result).toMatchObject({ ok: false, reason: 'invalid' })
    expect(save.status).toBe('empty')
  })

  it('reports a conflict when the save already exists', async () => {
    const { save, bundle } = await created()

    await expect(save.createSave(bundle)).resolves.toEqual({ ok: false, reason: 'conflict' })
  })

  it('reports a storage failure by its kind', async () => {
    const store = scriptedStore()
    vi.mocked(store.createSave).mockRejectedValue(new StorageError('full', 'full'))
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: null }),
    })

    await expect(save.createSave(newSave())).resolves.toEqual({ ok: false, reason: 'full' })
  })

  it('lets a bug through', async () => {
    const store = scriptedStore()
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: null }),
    })

    await expect(save.createSave(newSave())).rejects.toThrow('not scripted')
  })

  it.each([
    ['unavailable', 'unavailable'],
    ['outdated', 'outdated'],
  ] as const)('reports %s when storage never opened', async (kind, reason) => {
    const save = createActiveSave({ select: () => Promise.reject(new StorageError(kind, kind)) })

    await expect(save.createSave(newSave())).resolves.toEqual({ ok: false, reason })
  })
})

describe('replaceSave', () => {
  it('deletes the one save, then creates and loads the new one', async () => {
    const { save, bundle, name } = await created()
    const replacement = newSave()

    await expect(save.replaceSave(replacement)).resolves.toEqual({ ok: true })

    expect(save.status).toBe('ready')
    expect(save.current?.document.save.id).toBe(replacement.save.id)
    const store = await openLocalStore({ name })
    opened.push(store)
    expect((await store.listSaves()).map((s) => s.id)).toEqual([replacement.save.id])
    await expect(store.loadSave(bundle.save.id)).rejects.toThrow()
  })

  it('waits for queued writes, then deletes at the revision they reached', async () => {
    const { save, store, bundle } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'deleted' })
    vi.mocked(store.createSave).mockResolvedValue({
      outcome: 'applied',
      batch_id: 'b',
      revision: 0,
      versions: [],
    })
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    const replacing = save.replaceSave(newSave())
    await flush()
    expect(store.deleteSave).not.toHaveBeenCalled()
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 1))
    await replacing

    expect(store.deleteSave).toHaveBeenCalledWith(bundle.save.id, 1)
  })

  it('refuses edits while it replaces', async () => {
    const { save, store, bundle } = await onScripted()
    vi.mocked(store.deleteSave).mockReturnValue(new Promise(() => {}))

    void save.replaceSave(newSave())
    await flush()

    expect(
      save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }]),
    ).toEqual({ ok: false, reason: 'reloading' })
  })

  it('replaces nothing when another tab changed the save first', async () => {
    const { save, store, bundle } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'conflict', revision: 3 })

    await expect(save.replaceSave(newSave())).resolves.toEqual({ ok: false, reason: 'conflict' })

    expect(store.createSave).not.toHaveBeenCalled()
    expect(save.current?.document.save.id).toBe(bundle.save.id)
    expect(save.reloading).toBe(false)
  })

  it('reports a failed delete by its kind and keeps the save', async () => {
    const { save, store, bundle } = await onScripted()
    vi.mocked(store.deleteSave).mockRejectedValue(new StorageError('unavailable', 'down'))

    await expect(save.replaceSave(newSave())).resolves.toEqual({ ok: false, reason: 'unavailable' })

    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })

  it('lets a bug in the delete through', async () => {
    const { save } = await onScripted()

    await expect(save.replaceSave(newSave())).rejects.toThrow('not scripted')
    expect(save.reloading).toBe(false)
  })

  it('goes to setup when the delete went through but the create did not', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'deleted' })
    vi.mocked(store.createSave).mockRejectedValue(new StorageError('full', 'full'))

    await expect(save.replaceSave(newSave())).resolves.toEqual({ ok: false, reason: 'full' })

    expect(save.status).toBe('empty')
    expect(save.current).toBeNull()
    expect(save.replaceFailed).toBe('full')
  })

  it('forgets a failed replace once a save is created', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'deleted' })
    vi.mocked(store.createSave).mockRejectedValueOnce(new StorageError('full', 'full'))
    await save.replaceSave(newSave())
    vi.mocked(store.createSave).mockImplementation((_doc, batchId) =>
      Promise.resolve({ outcome: 'applied', batch_id: batchId, revision: 0, versions: [] }),
    )

    await expect(save.createSave(newSave())).resolves.toEqual({ ok: true })

    expect(save.replaceFailed).toBeNull()
  })

  it('records no failed replace when nothing was deleted', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'conflict', revision: 3 })

    await save.replaceSave(newSave())

    expect(save.replaceFailed).toBeNull()
  })

  it('just creates when no save is loaded', async () => {
    const { save } = onLocal()
    const bundle = newSave()

    await expect(save.replaceSave(bundle)).resolves.toEqual({ ok: true })

    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })
})

describe('toFile', () => {
  it('exports the loaded save as it stands, without what the store set', async () => {
    const { save, bundle } = await created()
    const now = new Date(2026, 10, 18)

    const file = save.toFile(now)

    expect(file.name).toBe('Test Manager — FM26 — 2026-11-18.fmsp.json')
    expect(JSON.parse(file.contents).save).toEqual(bundle)
  })

  it('stamps the file with the time by default', async () => {
    const { save } = await created()

    expect(Date.parse(JSON.parse(save.toFile().contents).exported_at)).toBeLessThanOrEqual(
      Date.now(),
    )
  })

  it('needs a loaded save', () => {
    expect(() => onLocal().save.toFile()).toThrow('no save is loaded')
  })
})

describe('persistence', () => {
  /** A browser that answers `persisted` and `persist` as told. */
  function storage(persisted: boolean | Error, persist: boolean | Error = false) {
    const answer = (value: boolean | Error) =>
      vi.fn(() => (value instanceof Error ? Promise.reject(value) : Promise.resolve(value)))
    return { persisted: answer(persisted), persist: answer(persist) }
  }

  async function editedWith(browser: ReturnType<typeof storage> | null) {
    const bundle = stamped(newSave())
    const store = scriptedStore()
    vi.mocked(store.loadSave).mockResolvedValue({ revision: 0, document: bundle })
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: bundle.save.id }),
      storage: browser,
    })
    await save.boot()
    const edit = () =>
      save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    return { save, edit }
  }

  it('asks for nothing before the first edit', async () => {
    const browser = storage(false)
    const { save } = await editedWith(browser)

    expect(browser.persisted).not.toHaveBeenCalled()
    expect(save.backupNudge).toBe(false)
  })

  it('asks once, after the first edit, and nudges when refused', async () => {
    const browser = storage(false, false)
    const { save, edit } = await editedWith(browser)

    edit()
    edit()
    await vi.waitFor(() => expect(save.backupNudge).toBe(true))

    expect(browser.persist).toHaveBeenCalledTimes(1)
    save.dismissBackupNudge()
    expect(save.backupNudge).toBe(false)
  })

  it('does not nudge when persistence is granted', async () => {
    const browser = storage(false, true)
    const { save, edit } = await editedWith(browser)

    edit()
    await vi.waitFor(() => expect(browser.persist).toHaveBeenCalled())
    await flush()

    expect(save.backupNudge).toBe(false)
  })

  it('does not ask again when the save already persists', async () => {
    const browser = storage(true)
    const { save, edit } = await editedWith(browser)

    edit()
    await vi.waitFor(() => expect(browser.persisted).toHaveBeenCalled())
    await flush()

    expect(browser.persist).not.toHaveBeenCalled()
    expect(save.backupNudge).toBe(false)
  })

  it('proves nothing when the browser fails to answer', async () => {
    const browser = storage(new Error('no'))
    const { save, edit } = await editedWith(browser)

    edit()
    await vi.waitFor(() => expect(browser.persisted).toHaveBeenCalled())
    await flush()

    expect(save.backupNudge).toBe(false)
  })

  it('does nothing in a browser with no storage manager', async () => {
    const { save, edit } = await editedWith(null)

    expect(edit()).toEqual({ ok: true })
    await flush()

    expect(save.backupNudge).toBe(false)
  })
})

describe('edit', () => {
  it('needs a loaded save', () => {
    const { save } = onLocal()

    expect(() => save.edit([])).toThrow('no save is loaded')
  })

  it('applies at once, then stores the change', async () => {
    const { save, bundle, name } = await created()
    const added = player(bundle.clubs[0].id, 'Optimistic')

    expect(save.edit([{ op: 'create', entity: 'player', row: added }])).toEqual({ ok: true })
    expect(save.current?.document.players.map((p) => p.name)).toContain('Optimistic')

    await save.settled()
    expect(save.saving).toBe('idle')
    expect(save.current?.revision).toBe(1)
    expect(save.current?.document.players.find((p) => p.id === added.id)?.version).toBe(1)

    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.current?.document.players.map((p) => p.name)).toContain('Optimistic')
  })

  it('refuses an invalid action and changes nothing', async () => {
    const { save, bundle } = await created()
    const before = $state.snapshot(save.current)

    const result = save.edit([
      { op: 'update', entity: 'player', row: { ...bundle.players[0], age: 3 } },
    ])

    expect(result.ok).toBe(false)
    expect($state.snapshot(save.current)).toEqual(before)
  })

  it('reloads after a conflict and says the change was not saved', async () => {
    const { bundle, name } = await created()
    const tabA = onLocal(name).save
    const tabB = onLocal(name).save
    await Promise.all([tabA.boot(), tabB.boot()])
    const target = $state.snapshot(tabA.current?.document.players[0])

    tabA.edit([{ op: 'update', entity: 'player', row: { ...target!, name: 'From A' } }])
    await tabA.settled()
    tabB.edit([{ op: 'update', entity: 'player', row: { ...target!, name: 'From B' } }])
    await tabB.settled()

    expect(tabB.notSaved).toBe('conflict')
    expect(tabB.current?.document.players.find((p) => p.id === bundle.players[0].id)?.name).toBe(
      'From A',
    )

    tabB.dismissNotSaved()
    expect(tabB.notSaved).toBeNull()
  })

  it('clears the not-saved notice on the next edit', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    store.sent[0].reject(new StorageError('full', 'full'))
    await save.settled()
    expect(save.notSaved).toBe('full')

    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    expect(save.notSaved).toBeNull()
  })

  it('holds after unavailable and resends on retry', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    expect(save.saving).toBe('saving')

    store.sent[0].reject(new StorageError('unavailable', 'down'))
    await save.settled()
    expect(save.saving).toBe('held')

    save.retry()
    store.sent[1].resolve(appliedFor(store.sent[1].batch, 1))
    await flush()
    await save.settled()
    expect(save.saving).toBe('idle')
    expect(store.sent[1].batch).toBe(store.sent[0].batch)
  })

  it('shows the outdated overlay when a write meets a newer save', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    store.sent[0].reject(new StorageError('outdated', 'newer'))
    await save.settled()

    expect(save.status).toBe('outdated')
  })

  it('reloads quietly when the store moved on underneath', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    store.sent[0].resolve(appliedFor(store.sent[0].batch, 7))
    await flush()
    await save.settled()

    expect(store.loadSave).toHaveBeenCalledTimes(2)
    expect(save.notSaved).toBeNull()
  })

  it('stamps nothing for a row deleted while its create was in flight', async () => {
    const { save, store, bundle } = await onScripted()
    const added = player(bundle.clubs[0].id, 'Short Lived')
    save.edit([{ op: 'create', entity: 'player', row: added }])
    save.edit([{ op: 'delete', entity: 'player', id: added.id }])

    store.sent[0].resolve(appliedFor(store.sent[0].batch, 1))
    await flush()

    expect(save.current?.document.players.some((p) => p.id === added.id)).toBe(false)
    expect(store.sent[1].batch.writes).toEqual([
      { op: 'delete', entity: 'player', id: added.id, version: 1 },
    ])
  })

  it('does nothing on retry or settle before a save is loaded', async () => {
    const { save } = onLocal()

    save.retry()

    await expect(save.settled()).resolves.toBeUndefined()
  })
})

describe('importBatch', () => {
  /** A batch adding one player to `bundle`'s club. */
  const adding = (bundle: SaveBundle) => ({
    batch_id: id(),
    writes: [
      {
        op: 'create' as const,
        entity: 'player' as const,
        row: player(bundle.clubs[0].id, 'Imported'),
      },
    ],
  })

  it('stores the batch, waiting on it, and reloads the save', async () => {
    const { save, bundle } = await created()
    const batch = adding(bundle)

    await expect(save.importBatch(batch)).resolves.toEqual({ outcome: 'applied' })

    expect(save.current?.document.players.map((p) => p.name)).toContain('Imported')
    expect(save.current?.revision).toBe(1)
  })

  it('lands queued writes first, refuses edits while it waits, and is never optimistic', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id, 'Queued') }])
    const batch = adding(bundle)

    const importing = save.importBatch(batch)
    await flush()
    expect(store.sent).toHaveLength(1)
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 1))
    await flush()
    await flush()

    expect(store.sent[1].batch).toBe(batch)
    expect(save.saving).toBe('saving')
    expect(save.current?.document.players.map((p) => p.name)).not.toContain('Imported')
    expect(
      save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }]),
    ).toEqual({ ok: false, reason: 'reloading' })

    store.sent[1].resolve(appliedFor(batch, 2))
    await expect(importing).resolves.toEqual({ outcome: 'applied' })
    expect(save.saving).toBe('idle')
    expect(store.loadSave).toHaveBeenCalledTimes(2)
  })

  it('resends a held change before the import', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    store.sent[0].reject(new StorageError('unavailable', 'down'))
    await save.settled()

    const importing = save.importBatch(adding(bundle))
    await flush()
    store.sent[1].resolve(appliedFor(store.sent[1].batch, 1))
    await flush()
    await flush()
    store.sent[2].resolve(appliedFor(store.sent[2].batch, 2))

    await expect(importing).resolves.toEqual({ outcome: 'applied' })
    expect(store.sent[1].batch).toBe(store.sent[0].batch)
  })

  it('is unavailable while a held change still can’t be stored', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    store.sent[0].reject(new StorageError('unavailable', 'down'))
    await save.settled()

    const importing = save.importBatch(adding(bundle))
    await flush()
    store.sent[1].reject(new StorageError('unavailable', 'still down'))

    await expect(importing).resolves.toEqual({ outcome: 'unavailable' })
    expect(store.sent).toHaveLength(2)
  })

  it('reports a storage failure by its kind, keeping the save, so the same batch can be retried', async () => {
    const { save, store, bundle } = await onScripted()
    const batch = adding(bundle)

    const first = save.importBatch(batch)
    await flush()
    store.sent[0].reject(new StorageError('unavailable', 'down'))
    await expect(first).resolves.toEqual({ outcome: 'unavailable' })
    expect(save.reloading).toBe(false)
    expect(save.saving).toBe('idle')

    const second = save.importBatch(batch)
    await flush()
    store.sent[1].resolve(appliedFor(batch, 1))
    await expect(second).resolves.toEqual({ outcome: 'applied' })
    expect(store.sent[1].batch).toBe(batch)
  })

  it('shows the outdated overlay when the save is newer than the code', async () => {
    const { save, store, bundle } = await onScripted()

    const importing = save.importBatch(adding(bundle))
    await flush()
    store.sent[0].reject(new StorageError('outdated', 'newer'))

    await expect(importing).resolves.toEqual({ outcome: 'outdated' })
    expect(save.status).toBe('outdated')
  })

  it('lets a bug through', async () => {
    const { save, store, bundle } = await onScripted()

    const importing = save.importBatch(adding(bundle))
    await flush()
    store.sent[0].reject(new Error('bug'))

    await expect(importing).rejects.toThrow('bug')
    expect(save.reloading).toBe(false)
  })

  it('passes on what the store refuses, reloading nothing', async () => {
    const { save, store, bundle } = await onScripted()
    const rejections = [{ entity: 'player', id: null, label: null, rule: 'shape', message: 'no' }]

    const importing = save.importBatch(adding(bundle))
    await flush()
    store.sent[0].resolve({ outcome: 'invalid', batch_id: 'b', rejections } as never)

    await expect(importing).resolves.toEqual({ outcome: 'invalid', rejections })
    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })

  it('reloads on a conflict and names what changed elsewhere', async () => {
    const { save, store, bundle } = await onScripted()
    const rows = [{ reason: 'gone' as const, entity: 'player' as const, id: bundle.players[0].id }]

    const importing = save.importBatch(adding(bundle))
    await flush()
    store.sent[0].resolve({ outcome: 'conflict', batch_id: 'b', revision: 3, rows })

    await expect(importing).resolves.toEqual({ outcome: 'conflict', rows })
    expect(store.loadSave).toHaveBeenCalledTimes(2)
  })

  it('needs a loaded save', async () => {
    await expect(createActiveSave().importBatch({ batch_id: 'b', writes: [] })).rejects.toThrow(
      'no save is loaded',
    )
  })
})

describe('checkCurrent', () => {
  it('asks nothing before a save is ready', async () => {
    const store = scriptedStore()
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: null }),
    })
    await save.boot()

    await save.checkCurrent()

    expect(store.isCurrent).not.toHaveBeenCalled()
  })

  it('keeps a current save', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.isCurrent).mockResolvedValue(true)

    await save.checkCurrent()

    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })

  it('reloads a save another tab changed', async () => {
    const { bundle, name } = await created()
    const tabA = onLocal(name).save
    const tabB = onLocal(name).save
    await Promise.all([tabA.boot(), tabB.boot()])

    tabA.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id, 'Elsewhere') }])
    await tabA.settled()
    await tabB.checkCurrent()

    expect(tabB.current?.document.players.map((p) => p.name)).toContain('Elsewhere')
  })

  it('leaves the queue to converge when writes are queued', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    await save.checkCurrent()

    expect(store.isCurrent).not.toHaveBeenCalled()
  })

  it('proves nothing when the check fails', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.isCurrent).mockRejectedValue(new StorageError('unavailable', 'down'))

    await save.checkCurrent()

    expect(save.status).toBe('ready')
    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })

  it("doesn't reload over an edit made while it asked", async () => {
    const { save, store, bundle } = await onScripted()
    let answer!: (current: boolean) => void
    vi.mocked(store.isCurrent).mockReturnValue(new Promise((resolve) => (answer = resolve)))

    const checking = save.checkCurrent()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    answer(false)
    await checking

    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })
})

describe('a reload', () => {
  const summary = (saveId: string): SaveSummary => ({
    id: saveId,
    manager_name: 'M',
    save_type: 'single_club',
    game_label: 'FM26',
    is_active: true,
  })

  /** Edit, then answer the batch with a conflict, so the queue reloads. */
  async function conflicted(
    load: (saveId: string) => Promise<LoadedSave>,
    listed: () => Promise<SaveSummary[]> = () => Promise.reject(new Error('not listed')),
    seen: (saveId: string) => void = () => {},
  ) {
    const scripted = await onScripted()
    const { save, store, bundle } = scripted
    seen(bundle.save.id)
    vi.mocked(store.loadSave).mockImplementation(load)
    vi.mocked(store.listSaves).mockImplementation(listed)
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    const { batch } = store.sent[0]
    store.sent[0].resolve({ outcome: 'conflict', batch_id: batch.batch_id, revision: 4, rows: [] })
    await flush()
    return scripted
  }

  it('refuses edits and focus checks until the stored save is back', async () => {
    let answer!: (loaded: LoadedSave) => void
    const { save, store, bundle } = await conflicted(
      () => new Promise((resolve) => (answer = resolve)),
    )
    expect(save.reloading).toBe(true)

    const result = save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    await save.checkCurrent()

    expect(result).toEqual({ ok: false, reason: 'reloading' })
    expect(store.isCurrent).not.toHaveBeenCalled()
    answer({ revision: 4, document: bundle })
    await save.settled()
    expect(save.reloading).toBe(false)
    expect(save.current?.revision).toBe(4)
    expect(store.sent).toHaveLength(1)
  })

  it('shows the outdated overlay when the stored save is newer than the code', async () => {
    const { save } = await conflicted(() => Promise.reject(new StorageError('outdated', 'newer')))
    await save.settled()

    expect(save.status).toBe('outdated')
  })

  it('goes to setup when another tab deleted the save', async () => {
    const { save } = await conflicted(
      () => Promise.reject(new StorageError('unavailable', 'gone')),
      () => Promise.resolve([]),
    )
    await save.settled()

    expect(save.status).toBe('empty')
    expect(save.current).toBeNull()
  })

  it('opens the save another tab replaced it with', async () => {
    const replacement = stamped(newSave())
    const { save, bundle } = await conflicted(
      (saveId) =>
        saveId === replacement.save.id
          ? Promise.resolve({ revision: 0, document: replacement })
          : Promise.reject(new StorageError('unavailable', 'gone')),
      () => Promise.resolve([summary(replacement.save.id)]),
    )
    await save.settled()

    expect(save.status).toBe('ready')
    expect(save.current?.document.save.id).toBe(replacement.save.id)
    expect(save.current?.document.save.id).not.toBe(bundle.save.id)
  })

  it.each([
    ['the saves cannot be listed', 'list'],
    ['the save is still there', 'same'],
    ['the other save will not load either', 'other'],
  ] as const)('keeps the copy when %s', async (_case, kind) => {
    let savedId = ''
    const { save, bundle } = await conflicted(
      () => Promise.reject(new StorageError('unavailable', 'down')),
      () =>
        kind === 'list'
          ? Promise.reject(new StorageError('unavailable', 'down'))
          : Promise.resolve([summary(kind === 'same' ? savedId : crypto.randomUUID())]),
      (id) => (savedId = id),
    )
    await save.settled()

    expect(save.status).toBe('ready')
    expect(save.current?.document.save.id).toBe(bundle.save.id)
    expect(save.reloading).toBe(false)
  })
})

describe('watch', () => {
  function fakeWindow(visibilityState: DocumentVisibilityState) {
    const doc = Object.assign(new EventTarget(), { visibilityState })
    return Object.assign(new EventTarget(), { document: doc }) as unknown as Window
  }

  it('checks on focus and on visibility while visible, until cleaned up', async () => {
    const { save } = await onScripted()
    const check = vi.spyOn(save, 'checkCurrent').mockResolvedValue()
    const win = fakeWindow('visible')

    const stop = save.watch(win)
    win.dispatchEvent(new Event('focus'))
    win.document.dispatchEvent(new Event('visibilitychange'))
    expect(check).toHaveBeenCalledTimes(2)

    stop()
    win.dispatchEvent(new Event('focus'))
    win.document.dispatchEvent(new Event('visibilitychange'))
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('does not check while hidden', async () => {
    const { save } = await onScripted()
    const check = vi.spyOn(save, 'checkCurrent').mockResolvedValue()
    const win = fakeWindow('hidden')

    save.watch(win)
    win.document.dispatchEvent(new Event('visibilitychange'))

    expect(check).not.toHaveBeenCalled()
  })

  it('watches the real window by default', async () => {
    const { save } = await onScripted()
    const check = vi.spyOn(save, 'checkCurrent').mockResolvedValue()

    const stop = save.watch()
    window.dispatchEvent(new Event('focus'))
    stop()

    expect(check).toHaveBeenCalledTimes(1)
  })
})

describe('Advance Season and its undo', () => {
  /** The created save's one club, advanced with its defaults. */
  async function advance(save: ActiveSave) {
    const doc = await save.settledDocument()
    const batch = advanceSeason(doc, advanceDefaults(doc, doc.clubs[0].id))
    expect(save.commit(batch)).toEqual({ ok: true })
    return batch
  }

  it('applies the advance at once, then stores it with its snapshot', async () => {
    const { save, name } = await created()

    const batch = await advance(save)

    expect(save.activeSeason?.label).toBe('2027/28')
    expect(save.current?.document.players.map((p) => p.age)).toEqual([25, 25])
    await save.settled()
    expect(save.snapshot).toEqual(batch.snapshot)
    expect(save.undoLabel).toBe('Test United, 2027/28')

    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.snapshot).toEqual(batch.snapshot)
    expect(reopened.undoLabel).toBe('Test United, 2027/28')
  })

  it('undoes it, dropping the snapshot for good', async () => {
    const { save, name } = await created()
    await advance(save)
    await save.settled()

    const doc = await save.settledDocument()
    expect(save.commit(undoAdvance(doc, save.snapshot!))).toEqual({ ok: true })
    expect(save.activeSeason?.label).toBe('2026/27')
    await save.settled()

    expect(save.snapshot).toBeNull()
    expect(save.undoLabel).toBeNull()
    expect(save.current?.document.players.map((p) => p.age)).toEqual([24, 24])
    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.snapshot).toBeNull()
    expect(reopened.current?.document.seasons.map((s) => s.label)).toEqual(['2026/27'])
  })

  it('drops the undo when an edit deletes the season it created', async () => {
    const { save, name } = await created()
    const batch = await advance(save)
    await save.settled()

    save.edit([{ op: 'delete', entity: 'season', id: batch.snapshot!.created_season_id }])
    await save.settled()

    expect(save.snapshot).toBeNull()
    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.snapshot).toBeNull()
  })

  it('offers the undo only on its own club', async () => {
    const { save } = await created()
    await advance(save)
    await save.settled()

    save.current!.document.save.active_club_id = id()

    expect(save.undoLabel).toBeNull()
  })

  it('refuses a batch the validators refuse, and changes nothing', async () => {
    const { save } = await created()
    const doc = await save.settledDocument()
    const before = $state.snapshot(save.current)

    const overlapping = advanceSeason(doc, {
      ...advanceDefaults(doc, doc.clubs[0].id),
      start_date: '2027-01-01',
    })

    expect(save.commit(overlapping)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(save.commit({ ...overlapping, writes: [] })).toMatchObject({
      ok: false,
      reason: 'invalid',
    })
    expect($state.snapshot(save.current)).toEqual(before)
  })

  it('refuses a batch while the save is reloading', async () => {
    const { save } = await created()
    const doc = await save.settledDocument()
    save.reloading = true

    const batch = advanceSeason(doc, advanceDefaults(doc, doc.clubs[0].id))

    expect(save.commit(batch)).toEqual({ ok: false, reason: 'reloading' })
  })

  it('needs a loaded save', async () => {
    const { save } = onLocal()

    expect(() => save.commit({ batch_id: id(), writes: [] })).toThrow('no save is loaded')
    await expect(save.settledDocument()).rejects.toThrow('no save is loaded')
  })

  it('reads no undo where the store cannot say', async () => {
    const { save, store } = await onScripted()

    expect(store.getSnapshot).toHaveBeenCalled()
    expect(save.snapshot).toBeNull()
  })
})
