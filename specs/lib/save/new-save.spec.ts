import { describe, expect, it } from 'vitest'
import { SAVE_TYPES } from '@thoross/fm-squad-planner-shared'
import {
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
      save_type: 'single_club',
      game_label: 'FM26',
      club_name: '',
      season_label: '2025/26',
      season_start: '2025-07-01',
      season_end: '2026-06-30',
      tenure_start: '2025-07-01',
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

describe('buildNewSave', () => {
  const ids = () => {
    let n = 0
    return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  }

  it('builds the save, its club and its season with the pointers set', () => {
    const result = buildNewSave(
      { ...defaultFields(), manager_name: ' Pep ', club_name: ' Orient ', save_type: 'journeyman' },
      ids(),
    )

    expect(result.ok).toBe(true)
    const bundle = result.ok ? result.value : undefined
    expect(bundle?.save).toMatchObject({
      id: '00000000-0000-4000-8000-000000000001',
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
  })

  it('mints fresh ids by default', () => {
    const result = buildNewSave({ ...defaultFields(), manager_name: 'A', club_name: 'B' })

    expect(result.ok && result.value.save.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it("refuses what the shared package's checks refuse", () => {
    const result = buildNewSave({
      ...defaultFields(),
      manager_name: '  ',
      club_name: 'B',
      season_end: '2025-01-01',
    })

    expect(result.ok).toBe(false)
    expect(result.ok ? [] : result.rejections.map((r) => r.path.at(-1))).toEqual(
      expect.arrayContaining(['manager_name', 'end_date']),
    )
  })
})
