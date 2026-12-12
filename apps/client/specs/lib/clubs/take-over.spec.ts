import { describe, expect, it } from 'vite-plus/test'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { PRESETS } from '#lib/formations/presets.ts'
import { CUSTOM_FORMATION } from '#lib/save/new-save.ts'
import { leftText, takeOver, takeOverDefaults, type TakeOverFields } from '#lib/clubs/take-over.ts'
import { applyEdits, checkEdits } from '#lib/save/write-queue.ts'
import { storedSave } from '#specs/fixtures/storedSave.ts'
import { withClub } from '#specs/fixtures/withClub.ts'

/** Every id minted, in order: `id-0`, `id-1`, … as real UUIDs. */
function counter(): () => string {
  let n = 0
  return () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`
}

function fieldsFor(save: SaveBundle, change: Partial<TakeOverFields> = {}): TakeOverFields {
  return { ...takeOverDefaults(save), club_name: 'New Town', ...change }
}

function applyValidTakeOver(save: SaveBundle, result: ReturnType<typeof takeOver>) {
  expect(result.ok).toBe(true)
  const edits = result.ok ? result.edits : []
  expect(checkEdits(save, edits)).toEqual([])
  return { edits, after: applyEdits(save, edits) }
}

describe('takeOverDefaults', () => {
  it("starts from the active club's season, the tenure at its start, the league blank", () => {
    const save = storedSave()
    save.seasons[0].league_name = 'League One'

    expect(takeOverDefaults(save)).toEqual({
      club_name: '',
      league_name: '',
      season_label: '2026/27',
      season_start: '2026-07-01',
      season_end: '2027-06-30',
      tenure_start: '2026-07-01',
      left_on: '2026-07-01',
      squad_start: 'import',
      formation: PRESETS[0].name,
    })
  })

  it("falls back to the game's first season when the active club has none", () => {
    const save = storedSave()
    save.clubs[0].active_season_id = null

    expect(takeOverDefaults(save)).toMatchObject({
      league_name: '',
      season_label: '2025/26',
      season_start: '2025-07-01',
      season_end: '2026-06-30',
      tenure_start: '2025-07-01',
      left_on: '2025-07-01',
    })
  })
})

describe('takeOver', () => {
  it('creates the club and its season, and makes it the active club', () => {
    const save = storedSave()
    const mint = counter()
    const result = takeOver(save, fieldsFor(save, { club_name: '  New Town ' }), mint)
    const { after } = applyValidTakeOver(save, result)
    const club = after.clubs.find((c) => c.name === 'New Town')!
    expect(club).toMatchObject({
      save_id: save.save.id,
      league_name: null,
      tenure_start: '2026-07-01',
      tenure_end: null,
      active_formation_id: null,
    })
    expect(after.save.active_club_id).toBe(club.id)
    expect(after.seasons.find((s) => s.id === club.active_season_id)).toMatchObject({
      club_id: club.id,
      label: '2026/27',
      start_date: '2026-07-01',
      end_date: '2027-06-30',
      league_name: null,
      wage_budget: null,
      squad_max: null,
    })
  })

  it('names the league on the club and its first season', () => {
    const save = storedSave()
    const result = takeOver(save, fieldsFor(save, { league_name: ' Serie B ' }))
    const after = applyEdits(save, result.ok ? result.edits : [])

    const club = after.clubs.find((c) => c.name === 'New Town')!
    expect(club.league_name).toBe('Serie B')
    expect(after.seasons.find((s) => s.club_id === club.id)!.league_name).toBe('Serie B')
  })

  it('turns a single-club save into a journeyman save in the same batch', () => {
    const save = storedSave()
    const result = takeOver(save, fieldsFor(save))
    const edits = result.ok ? result.edits : []

    const saveEdits = edits.filter((e) => e.entity === 'save')
    expect(saveEdits).toHaveLength(1)
    expect(applyEdits(save, edits).save.save_type).toBe('journeyman')
  })

  it('leaves a journeyman save journeyman', () => {
    const save = storedSave()
    save.save.save_type = 'journeyman'
    const result = takeOver(save, fieldsFor(save))

    expect(applyEdits(save, result.ok ? result.edits : []).save.save_type).toBe('journeyman')
  })

  it('ends the tenure at every club still in post, and no other', () => {
    const save = storedSave()
    const left = withClub(save, 'Old Rovers', { start: '2020-07-01', end: '2021-05-01' })
    const result = takeOver(save, fieldsFor(save, { left_on: '2026-12-01' }))
    const { after, edits } = applyValidTakeOver(save, result)
    expect(after.clubs.find((c) => c.id === save.clubs[0].id)!.tenure_end).toBe('2026-12-01')
    expect(after.clubs.find((c) => c.id === left)!.tenure_end).toBe('2021-05-01')
    expect(edits.filter((e) => e.entity === 'club' && e.op === 'update')).toHaveLength(1)
  })

  it('refuses to leave a club before taking charge of it', () => {
    const save = storedSave()
    const result = takeOver(save, fieldsFor(save, { left_on: '2026-01-01' }))

    expect(checkEdits(save, result.ok ? result.edits : []).length).toBeGreaterThan(0)
  })

  it('lets the season overlap, and share a label with, a season at another club', () => {
    const save = storedSave()
    const result = takeOver(
      save,
      fieldsFor(save, {
        season_label: '2026/27',
        season_start: '2026-09-01',
        season_end: '2027-08-31',
        tenure_start: '2026-11-01',
        left_on: '2026-10-31',
      }),
    )

    expect(checkEdits(save, result.ok ? result.edits : [])).toEqual([])
  })

  it('creates no formation when the squad comes from FM', () => {
    const save = storedSave()
    const result = takeOver(save, fieldsFor(save, { squad_start: 'import' }))
    const after = applyEdits(save, result.ok ? result.edits : [])

    expect(after.formations).toEqual([])
  })

  it('writes the picked preset, made active, when the squad is built by hand', () => {
    const save = storedSave()
    const preset = PRESETS[2]
    const result = takeOver(
      save,
      fieldsFor(save, { squad_start: 'by_hand', formation: preset.name }),
    )
    const { after } = applyValidTakeOver(save, result)
    const club = after.clubs.find((c) => c.name === 'New Town')!
    const formation = after.formations.find((f) => f.club_id === club.id)!
    expect(formation).toMatchObject({ name: preset.name, sort_order: 0 })
    expect(club.active_formation_id).toBe(formation.id)
    expect(
      after.formation_positions
        .filter((p) => p.formation_id === formation.id)
        .map((p) => p.slot_code)
        .sort(),
    ).toEqual([...preset.slots].sort())
  })

  it('creates no formation for Custom…, which the depth chart asks for', () => {
    const save = storedSave()
    const result = takeOver(
      save,
      fieldsFor(save, { squad_start: 'by_hand', formation: CUSTOM_FORMATION }),
    )

    expect(applyEdits(save, result.ok ? result.edits : []).formations).toEqual([])
  })

  it('refuses a blank club name', () => {
    const save = storedSave()
    const result = takeOver(save, fieldsFor(save, { club_name: '  ' }))

    expect(result).toEqual({ ok: false, problems: ['Name the club you are taking over.'] })
  })
})

describe('leftText', () => {
  it('says when the manager left the club', () => {
    const save = storedSave()
    save.clubs[0].tenure_end = '2028-12-01'

    expect(leftText(save.clubs[0])).toBe('You left Test United on 1 Dec 2028')
  })

  it('says nothing while the manager is in post', () => {
    expect(leftText(storedSave().clubs[0])).toBeNull()
  })

  it('says nothing with no club', () => {
    expect(leftText(null)).toBeNull()
  })
})
