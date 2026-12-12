import { expect, vi, describe, it } from 'vite-plus/test'
import {
  created,
  getBundleDetails,
  getSaveFixtures,
  onLocal,
  onScripted,
  stamped,
} from '../testing/activeSaveFixtures'
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { fullSave } from '#specs/lib/storage/testing/fixtures.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id, player } from '#specs/fixtures/utils.ts'
import { applyEdits } from '#lib/save/write-queue.ts'
import { addFormation, positionsOf } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { place } from '#lib/depth-chart/operations.ts'
import { scriptedStore } from '../testing/scripted-store'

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
    const { bundle, club, other, elsewhere } = getBundleDetails(stamped(newSave()))
    const { save } = await getSaveFixtures({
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
    const { bundle, elsewhere, other, club } = getBundleDetails(stamped(newSave()))
    const { save } = await getSaveFixtures({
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
