// What the review's changes table counts and undoes (Figma 93-2): the fields
// a row supplies, and whether a Keep still holds over the row's edits.
import { describe, expect, it } from 'vite-plus/test'
import {
  keepEdit,
  propose,
  stillKept,
  suppliedFields,
  undoKeep,
  type FieldChange,
} from '#lib/import/propose.ts'
import { fileRows, member, raw, slice } from './testing/club'

const firstRow = (fields: Record<string, unknown>) => fileRows(raw('Ann Able', fields))[0]!.row!

describe('suppliedFields', () => {
  it('counts the four every row has, then each optional field the row gives', () => {
    expect(suppliedFields(firstRow({ age: 24, hierarchy: 'influential' }))).toEqual([
      'name',
      'positions',
      'current_ability',
      'potential',
      'age',
      'hierarchy',
    ])
  })
})

describe('Keep and Undo', () => {
  const ann = member('Ann Able', { age: 24 })
  const diffOf = (edits = {}) =>
    (
      propose(fileRows(raw('Ann Able', { age: 25 })), slice(ann), {
        0: { included: true, target: 'auto', edits },
      }).rows[0] as { diff: readonly FieldChange[] }
    ).diff
  const [age] = diffOf()

  it('holds while the edits keep the stored value, and Undo brings the file’s value back', () => {
    const kept = keepEdit(age!)
    expect(diffOf(kept)).toEqual([])
    expect(stillKept(age!, kept)).toBe(true)

    const undone = undoKeep(age!, { ...kept, hierarchy: 'influential' })
    expect(undone).toEqual({ hierarchy: 'influential' })
    expect(diffOf(undone).map((c) => c.field)).toEqual(['age', 'hierarchy'])
  })

  it('stops holding once the field is corrected to something else', () => {
    expect(stillKept(age!, { age: 30 })).toBe(false)
  })

  it('compares a kept current ability as stars and scale together', () => {
    const youth = member('Ann Able', { current_ability_scale: 'youth' })
    const [ca] = (
      propose(fileRows(raw('Ann Able')), slice(youth), {}).rows[0] as {
        diff: readonly FieldChange[]
      }
    ).diff
    expect(stillKept(ca!, keepEdit(ca!))).toBe(true)
    expect(stillKept(ca!, { current_ability_stars: 3 })).toBe(false)
  })
})
