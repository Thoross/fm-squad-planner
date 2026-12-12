import { describe, expect, it } from 'vite-plus/test'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { PRESETS } from '#lib/formations/presets.ts'
import {
  bandName,
  formationName,
  inReadingOrder,
  positionsFor,
  presetMatching,
  shapeProblem,
} from '#lib/formations/shape.ts'

const codes = (text: string) => text.split(' ') as SlotCode[]
const presetSlots = (name: string) => PRESETS.find((p) => p.name === name)!.slots

describe('the grid reading order', () => {
  it('puts GK first, then each row from defence up, left to right', () => {
    expect(inReadingOrder(codes('ST AML GK AMR DR DM DL DCR DCL MCL MCR'))).toEqual(
      codes('GK DL DCL DCR DR DM MCL MCR AML AMR ST'),
    )
  })

  it('reads wing-backs across their row with the DMs', () => {
    expect(inReadingOrder(codes('WBR DM WBL DMR DML'))).toEqual(codes('WBL DML DM DMR WBR'))
  })
})

describe('positionsFor', () => {
  const ids = () => {
    let n = 0
    return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  }

  it('builds one position per slot, in reading order, at depth 2 with no roles', () => {
    const positions = positionsFor('f', codes('ST GK DCR DCL'), ids())
    expect(positions).toEqual([
      {
        id: '00000000-0000-4000-8000-000000000001',
        formation_id: 'f',
        slot_code: 'GK',
        position_group: 'Goalkeeper',
        depth: 2,
        in_possession_role: null,
        out_of_possession_role: null,
        sort_order: 0,
      },
      expect.objectContaining({ slot_code: 'DCL', position_group: 'Centre-Back', sort_order: 1 }),
      expect.objectContaining({ slot_code: 'DCR', position_group: 'Centre-Back', sort_order: 2 }),
      expect.objectContaining({ slot_code: 'ST', position_group: 'Striker', sort_order: 3 }),
    ])
  })

  it('mints a fresh id for every position by default', () => {
    const positions = positionsFor('f', presetSlots('4-4-2'))
    expect(new Set(positions.map((p) => p.id)).size).toBe(11)
  })
})

describe('naming', () => {
  it('names a set that matches a preset after it, whatever the order', () => {
    expect(formationName([...presetSlots('3-5-2 (wing-backs)')].reverse())).toBe(
      '3-5-2 (wing-backs)',
    )
    expect(presetMatching(presetSlots('4-4-2'))?.name).toBe('4-4-2')
  })

  it('names any other set by its bands, counted from defence up', () => {
    // A Christmas tree: 4-3-2-1, which is also the flat three's band name.
    const tree = codes('GK DL DCL DCR DR MCL MC MCR AMCL AMCR ST')
    expect(presetMatching(tree)).toBeUndefined()
    expect(formationName(tree)).toBe('4-3-2-1')
    expect(bandName(presetSlots('3-5-2 (wing-backs)'))).toBe('3-3-2-2')
  })

  it('names a set with no outfield slots nothing', () => {
    expect(formationName([])).toBe('')
    expect(formationName(codes('GK'))).toBe('')
  })
})

describe('shapeProblem', () => {
  it('accepts eleven with one GK', () => {
    expect(shapeProblem(presetSlots('4-4-2'))).toBeNull()
  })

  it.each([
    [[], 'Pick 11 positions.'],
    [codes('GK DL DCL'), 'Pick 8 more positions.'],
    [codes('GK DL DCL DCR DR ML MCL MCR MR STL'), 'Pick 1 more position.'],
    [codes('GK DL DC DCL DCR DR ML MCL MCR MR STL STR'), 'Take 1 position off.'],
    [codes('GK DL DC DCL DCR DR ML MC MCL MCR MR STL STR'), 'Take 2 positions off.'],
    [codes('DL DC DCL DCR DR ML MCL MCR MR STL STR'), 'A formation needs a GK.'],
  ])('refuses %j: %s', (slots, problem) => {
    expect(shapeProblem(slots)).toBe(problem)
  })
})
