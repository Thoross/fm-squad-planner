// A row's fields in the detail pane (ADR 0016 §4): the controls read the raw
// row with the edits over it, each change is an edit, and a rejection goes
// under the field that owns its column.
import { describe, expect, it } from 'vite-plus/test'
import { validateCanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import { editOf, paneFieldOf, rowFieldsOf } from '#lib/import/row-fields.ts'
import { raw } from './testing/club'

describe('rowFieldsOf', () => {
  it('reads the raw row with the edits over it', () => {
    const fields = rowFieldsOf(raw('Ann', { age: 20, nationality: 'FR' }), { age: 21 })

    expect(fields).toEqual({
      age: 21,
      nationality: 'FR',
      positions: ['DC'],
      stars: 3,
      scale: 'first_team',
      floor: 3,
      ceiling: 4,
      selectedSlot: null,
    })
  })

  it('reads a known Starting XI slot', () => {
    expect(rowFieldsOf(raw('Ann', { selected_slot: 'ST' }), {}).selectedSlot).toBe('ST')
  })

  it('reads a value no control can hold as empty', () => {
    const fields = rowFieldsOf(
      raw('Ann', {
        age: 'old',
        nationality: 'QQ',
        positions: ['DC', 'ZZ'],
        current_ability_stars: 'x',
        selected_slot: 'FOO',
      }),
      {},
    )

    expect(fields).toMatchObject({
      age: null,
      nationality: null,
      positions: ['DC'],
      stars: null,
      selectedSlot: null,
    })
  })

  it('reads a fixed potential with no ceiling, and copes with a row that isn’t an object', () => {
    expect(rowFieldsOf(raw('Ann', { potential_ceiling: 3 }), {})).toMatchObject({
      floor: 3,
      ceiling: null,
    })
    expect(rowFieldsOf('junk', {})).toMatchObject({ age: null, positions: [], scale: 'first_team' })
  })
})

describe('editOf', () => {
  const fields = rowFieldsOf(raw('Ann', { potential_ceiling: 3 }), {})

  it('turns a cleared control into an absent column', () => {
    expect(editOf(fields, 'age', null)).toEqual({ age: undefined })
    expect(editOf(fields, 'selectedSlot', null)).toEqual({ selected_slot: undefined })
  })

  it('moves a fixed potential’s ceiling with its floor', () => {
    expect(editOf(fields, 'floor', 4)).toEqual({ potential_floor: 4, potential_ceiling: 4 })
    const ranged = rowFieldsOf(raw('Ann'), {})
    expect(editOf(ranged, 'floor', 3.5)).toEqual({ potential_floor: 3.5 })
  })

  it('makes a removed ceiling the floor again', () => {
    expect(editOf(rowFieldsOf(raw('Ann'), {}), 'ceiling', null)).toEqual({ potential_ceiling: 3 })
  })

  it('writes positions, current ability and its scale, and the nation as columns', () => {
    expect(editOf(fields, 'positions', ['DM', 'MC'] as never)).toEqual({ positions: ['DM', 'MC'] })
    expect(editOf(fields, 'stars', 2.5)).toEqual({ current_ability_stars: 2.5 })
    expect(editOf(fields, 'scale', 'youth')).toEqual({ current_ability_scale: 'youth' })
    expect(editOf(fields, 'nationality', 'FR' as never)).toEqual({ nationality: 'FR' })
  })
})

describe('paneFieldOf', () => {
  const rejectionsOf = (row: unknown) => {
    const result = validateCanonicalRow(row, 0)
    return result.ok ? [] : result.rejections
  }

  it.each([
    [{ age: -3 }, 'age'],
    [{ nationality: 'QQ' }, 'nationality'],
    [{ positions: ['ZZ'] }, 'positions'],
    [{ current_ability_stars: 4.2 }, 'current_ability'],
    [{ current_ability_stars: 4.5 }, 'current_ability'],
    [{ potential_floor: 3.3 }, 'potential'],
    [{ selected_slot: 'FOO' }, 'selected_slot'],
  ])('puts a rejection of %o under %s', (fields, field) => {
    const [rejection] = rejectionsOf(raw('Ann', fields))

    expect(paneFieldOf(rejection!)).toBe(field)
  })

  it('has no field for a column the pane can’t edit', () => {
    const [rejection] = rejectionsOf(raw('Ann', { contract_type: 'forever' }))

    expect(paneFieldOf(rejection!)).toBeNull()
  })
})
