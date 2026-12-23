import { describe, expect, it } from 'vite-plus/test'
import { SAVE_TYPES } from '@thoross/fm-squad-planner-shared'
import {
  CUSTOM_FORMATION,
  FORMATION_OPTIONS,
  SQUAD_START_CHOICES,
  SAVE_TYPE_CHOICES,
  SAVE_TYPE_LABELS,
  buildNewSave,
  defaultFields,
  defaultSeason,
} from '#lib/save/new-save.ts'

describe('the setup defaults', () => {
  it("are an English season, the game's first, with tenure from its start", () => {
    expect(defaultFields()).toEqual({
      manager_name: '',
      save_name: '',
      save_type: 'single_club',
      game_label: 'FM26',
      club_name: '',
      season_label: '2025/26',
      season_start: '2025-07-01',
      season_end: '2026-06-30',
      tenure_start: '2025-07-01',
      squad_start: 'import',
      formation: '4-4-2',
    })
  })

  it('follow the game label', () => {
    expect(defaultSeason('FM27')).toEqual({
      season_label: '2026/27',
      season_start: '2026-07-01',
      season_end: '2027-06-30',
    })
  })
})

it('names every save type, and only those', () => {
  expect(Object.keys(SAVE_TYPE_LABELS)).toEqual([...SAVE_TYPES])
})

it('offers each save type as a choice, keyed by type, with its label and hint', () => {
  expect(SAVE_TYPE_CHOICES).toEqual([
    {
      key: 'single_club',
      label: 'Single club',
      hint: 'One club for the whole save. Club switching stays hidden.',
    },
    {
      key: 'journeyman',
      label: 'Journeyman',
      hint: 'You will move between clubs. Each keeps its own squad and transfer plans.',
    },
  ])
})

it('asks how the squad will start: import first, the default, then by hand', () => {
  expect(SQUAD_START_CHOICES.map((choice) => choice.label)).toEqual([
    'Import from FM',
    'Build it by hand',
  ])
  expect(defaultFields().squad_start).toBe(SQUAD_START_CHOICES[0].key)
})

it('offers the ten presets and then Custom… as formations', () => {
  expect(FORMATION_OPTIONS).toHaveLength(11)
  expect(FORMATION_OPTIONS[0]).toEqual({ key: '4-4-2', label: '4-4-2' })
  expect(FORMATION_OPTIONS.at(-1)).toEqual({ key: CUSTOM_FORMATION, label: 'Custom…' })
})

describe('buildNewSave', () => {
  const ids = () => {
    let n = 0
    return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  }

  it('builds the save, its club and its season with the pointers set', () => {
    const result = buildNewSave(
      {
        ...defaultFields(),
        manager_name: ' Pep ',
        save_name: ' Road to Europe ',
        club_name: ' Orient ',
        save_type: 'journeyman',
      },
      ids(),
    )

    expect(result.ok).toBe(true)
    const bundle = result.ok ? result.value : undefined
    expect(bundle?.save).toMatchObject({
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Road to Europe',
      manager_name: 'Pep',
      save_type: 'journeyman',
      game_label: 'FM26',
      active_club_id: '00000000-0000-4000-8000-000000000002',
    })
    expect(bundle?.clubs).toMatchObject([
      {
        name: 'Orient',
        tenure_start: '2025-07-01',
        active_season_id: '00000000-0000-4000-8000-000000000003',
      },
    ])
    expect(bundle?.seasons).toMatchObject([
      { label: '2025/26', start_date: '2025-07-01', end_date: '2026-06-30' },
    ])
    expect(bundle?.players).toEqual([])
    expect(bundle?.formations).toEqual([])
    expect(bundle?.clubs[0].active_formation_id).toBeNull()
  })

  it('writes no formation for a squad imported from FM, whatever the formation field says', () => {
    const result = buildNewSave(
      {
        ...defaultFields(),
        manager_name: 'A',
        save_name: 'A',
        club_name: 'B',
        formation: '4-2-3-1',
      },
      ids(),
    )

    expect(result.ok && result.value.formations).toEqual([])
  })

  it('writes the chosen preset, active, for a squad built by hand', () => {
    const result = buildNewSave(
      {
        ...defaultFields(),
        manager_name: 'A',
        save_name: 'A',
        club_name: 'B',
        squad_start: 'by_hand',
        formation: '4-2-3-1',
      },
      ids(),
    )

    expect(result.ok).toBe(true)
    const bundle = result.ok ? result.value : undefined
    expect(bundle?.formations).toMatchObject([
      {
        id: '00000000-0000-4000-8000-000000000004',
        club_id: '00000000-0000-4000-8000-000000000002',
        name: '4-2-3-1',
        sort_order: 0,
      },
    ])
    expect(bundle?.clubs[0].active_formation_id).toBe('00000000-0000-4000-8000-000000000004')
    expect(bundle?.formation_positions.map((p) => p.slot_code)).toEqual(
      'GK DL DCL DCR DR DML DMR AML AMC AMR ST'.split(' '),
    )
  })

  it('writes no formation when building by hand from a custom shape', () => {
    const result = buildNewSave(
      {
        ...defaultFields(),
        manager_name: 'A',
        save_name: 'A',
        club_name: 'B',
        squad_start: 'by_hand',
        formation: CUSTOM_FORMATION,
      },
      ids(),
    )

    expect(result.ok && result.value.formations).toEqual([])
    expect(result.ok && result.value.clubs[0].active_formation_id).toBeNull()
  })

  it('mints fresh ids by default', () => {
    const result = buildNewSave({
      ...defaultFields(),
      manager_name: 'A',
      save_name: 'A',
      club_name: 'B',
    })

    expect(result.ok && result.value.save.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it("refuses what the shared package's checks refuse", () => {
    const result = buildNewSave({
      ...defaultFields(),
      manager_name: '  ',
      save_name: '  ',
      club_name: 'B',
      season_end: '2025-01-01',
    })

    expect(result.ok).toBe(false)
    expect(result.ok ? [] : result.rejections.map((r) => r.path.at(-1))).toEqual(
      expect.arrayContaining(['name', 'manager_name', 'end_date']),
    )
  })
})
