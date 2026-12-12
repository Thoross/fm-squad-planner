import { describe, expect, it } from 'vite-plus/test'
import { BASE_POSITIONS, SLOT_CODES } from '@thoross/fm-squad-planner-shared/catalogue'
import {
  BASE_PITCH,
  PITCH,
  TYPEAHEAD_WINDOW_MS,
  entryCode,
  move,
  take,
  toggle,
  toggleGroup,
  typeAhead,
} from '#lib/positions/pitch.ts'

describe('the pitch', () => {
  it('lays out every slot code once, attack at the top and GK at the bottom', () => {
    const codes = PITCH.flat().filter((code) => code !== null)
    expect([...codes].sort()).toEqual([...SLOT_CODES].sort())
    expect(PITCH[0]).toEqual([null, 'STL', 'ST', 'STR', null])
    expect(PITCH.at(-1)).toEqual([null, null, 'GK', null, null])
  })

  it('speaks DM and ST, never DMC or STC', () => {
    expect(PITCH.flat()).not.toContain('DMC')
    expect(PITCH.flat()).not.toContain('STC')
  })
})

describe('move', () => {
  it.each([
    ['DC', 'up', 'DM'],
    ['DC', 'down', 'GK'],
    ['DC', 'left', 'DCL'],
    ['DC', 'right', 'DCR'],
    ['MR', 'left', 'MCR'],
  ] as const)('%s %s lands on %s', (from, direction, to) => {
    expect(move(from, direction)).toBe(to)
  })

  it.each([
    ['ST', 'up'],
    ['GK', 'down'],
    ['DL', 'left'],
    ['DR', 'right'],
    ['STL', 'left'],
    ['STR', 'right'],
    ['GK', 'left'],
    ['GK', 'right'],
  ] as const)('%s %s stops at the edge', (from, direction) => {
    expect(move(from, direction)).toBe(from)
  })

  it.each([
    ['AML', 'up', 'STL'],
    ['AMR', 'up', 'STR'],
    ['DL', 'down', 'GK'],
    ['DR', 'down', 'GK'],
    ['DCL', 'down', 'GK'],
  ] as const)('%s %s into a gap lands on the nearest cell, %s', (from, direction, to) => {
    expect(move(from, direction)).toBe(to)
  })
})

describe('toggle', () => {
  it('adds a code, keeping catalogue order', () => {
    expect(toggle(['DR'], 'DC')).toEqual(['DC', 'DR'])
  })

  it('removes a code that is in', () => {
    expect(toggle(['DC', 'DR'], 'DC')).toEqual(['DR'])
  })

  it('may remove the last code, leaving the empty set', () => {
    expect(toggle(['GK'], 'GK')).toEqual([])
  })
})

describe('toggleGroup', () => {
  it('leaves the set alone for a code the catalogue does not define', () => {
    expect(toggleGroup(['DC'], 'DMC')).toEqual(['DC'])
  })

  it("takes a full-back's group, which is both sides", () => {
    expect(toggleGroup([], 'DR')).toEqual(['DR', 'DL'])
  })

  it('adds the whole group when none of it is in', () => {
    expect(toggleGroup(['GK'], 'DCR')).toEqual(['GK', 'DC', 'DCR', 'DCL'])
  })

  it('adds the rest of the group when only part of it is in', () => {
    expect(toggleGroup(['DCL'], 'DCR')).toEqual(['DC', 'DCR', 'DCL'])
  })

  it('removes the whole group when all of it is in', () => {
    expect(toggleGroup(['DC', 'DCR', 'DCL', 'DR'], 'DC')).toEqual(['DR'])
  })
})

describe('take', () => {
  it('toggles one code', () => {
    expect(take(['DC'], 'DCR', false)).toEqual(['DC', 'DCR'])
  })

  it('toggles the whole group', () => {
    expect(take(['DC'], 'DCR', true)).toEqual(['DC', 'DCR', 'DCL'])
  })
})

describe('entryCode', () => {
  it('is the first chosen code in catalogue order', () => {
    expect(entryCode(['AMC', 'DCR'])).toBe('DCR')
  })

  it('is GK when nothing is chosen', () => {
    expect(entryCode([])).toBe('GK')
  })
})

describe('typeAhead', () => {
  it('jumps to the first code starting with a letter, in catalogue order', () => {
    expect(typeAhead(null, 'd', 0)).toEqual({ code: 'DC', typed: { text: 'D', at: 0 } })
  })

  it('extends what was typed within the window', () => {
    const a = typeAhead(null, 'a', 0)
    const am = typeAhead(a.typed, 'm', 100)
    const amr = typeAhead(am.typed, 'r', 200)
    expect([a.code, am.code, amr.code]).toEqual(['AMC', 'AMC', 'AMR'])
  })

  it('prefers the exact code to a longer one that starts with it', () => {
    const d = typeAhead(null, 'd', 0)
    expect(typeAhead(d.typed, 'm', 10).code).toBe('DM')
  })

  it('starts again once the window has passed', () => {
    const d = typeAhead(null, 'd', 0)
    expect(typeAhead(d.typed, 'm', TYPEAHEAD_WINDOW_MS).code).toBe('MC')
  })

  it('takes the right side first within a pair', () => {
    expect(typeAhead(null, 'w', 0).code).toBe('WBR')
  })

  it('finds nothing for letters no code starts with', () => {
    expect(typeAhead(null, 'x', 0).code).toBeUndefined()
  })
})

describe('the base pitch', () => {
  it('shows the 14 base positions where the full pitch has them, the side slots as gaps', () => {
    const codes = BASE_PITCH.flat().filter((code) => code !== null)
    expect([...codes].sort()).toEqual([...BASE_POSITIONS].sort())
    expect(BASE_PITCH[0]).toEqual([null, null, 'ST', null, null])
    expect(BASE_PITCH[4]).toEqual(['DL', null, 'DC', null, 'DR'])
  })

  it('moves past the side-slot gaps', () => {
    expect(move('DL', 'right', BASE_PITCH)).toBe('DC')
    expect(move('AMC', 'up', BASE_PITCH)).toBe('ST')
    expect(move('AML', 'up', BASE_PITCH)).toBe('ST')
  })

  it('takes only the group members it shows', () => {
    expect(toggleGroup([], 'DC', BASE_PITCH)).toEqual(['DC'])
    // A full-back's group is both sides, all of them base positions.
    expect(take([], 'DL', true, BASE_PITCH)).toEqual(toggleGroup([], 'DL'))
    expect(take([], 'DL', true, BASE_PITCH)).toHaveLength(2)
  })

  it('enters on a chosen code it shows, or GK', () => {
    expect(entryCode(['DCR', 'MC'], BASE_PITCH)).toBe('MC')
    expect(entryCode(['DCR'], BASE_PITCH)).toBe('GK')
  })

  it('types ahead only to codes it shows', () => {
    expect(typeAhead(null, 's', 0, BASE_PITCH).code).toBe('ST')
    expect(typeAhead({ text: 'D', at: 0 }, 'c', 1, BASE_PITCH).code).toBe('DC')
    expect(typeAhead({ text: 'DC', at: 0 }, 'l', 1, BASE_PITCH).code).toBeUndefined()
  })
})
