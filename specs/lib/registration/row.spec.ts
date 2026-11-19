import { describe, expect, it } from 'vitest'
import type { LimitCount, Registration } from '#lib/registration/registration.ts'
import { rowBoxes, rowName } from '#lib/registration/row.ts'

const unset: LimitCount = { limit: null, count: 0, unknown: 0, status: 'unset' }

/** A result with every limit unset unless given. */
function counted(fields: Partial<Registration> = {}): Registration {
  return {
    squad: { ...unset, count: 21 },
    foreign: unset,
    homegrown_club: unset,
    homegrown_nation: unset,
    loaned_in: unset,
    loaned_out: unset,
    registered: [],
    exempt: [],
    unknown_age_counted: [],
    ...fields,
  }
}

describe('the registration row’s boxes', () => {
  it('always has the Squad box, as the bare count when it has no limit', () => {
    expect(rowBoxes(counted())).toEqual([
      { key: 'squad', label: 'Squad', count: '21', marker: '', status: 'unset' },
    ])
  })

  it('has one box per limit that has a value, in the ADR’s order and names', () => {
    const boxes = rowBoxes(
      counted({
        squad: { limit: 25, count: 21, unknown: 0, status: 'ok' },
        foreign: { limit: 4, count: 3, unknown: 2, status: 'maybe' },
        homegrown_club: { limit: 4, count: 2, unknown: 0, status: 'under' },
        homegrown_nation: { limit: 8, count: 8, unknown: 0, status: 'ok' },
        loaned_in: { limit: 2, count: 2, unknown: 0, status: 'at' },
        loaned_out: { limit: 1, count: 3, unknown: 0, status: 'over' },
      }),
    )

    expect(boxes.map((b) => [b.label, b.count, b.marker])).toEqual([
      ['Squad', '21/25', '✓'],
      ['Foreign', '3+2?/4', '?'],
      ['HG club', '2/4', '✕'],
      ['HG nation', '8/8', '✓'],
      ['Loan in', '2/2', '✓'],
      ['Loan out', '3/1', '✕'],
    ])
  })

  it('shows the unknowns in a count even when the limit still passes', () => {
    const [, foreign] = rowBoxes(
      counted({ foreign: { limit: 6, count: 3, unknown: 2, status: 'ok' } }),
    )

    expect(foreign).toMatchObject({ count: '3+2?/6', marker: '✓' })
  })

  it('leaves out a limit set to nothing', () => {
    const boxes = rowBoxes(counted({ foreign: { ...unset, count: 3, unknown: 1 } }))

    expect(boxes.map((b) => b.key)).toEqual(['squad'])
  })
})

describe('the registration row’s accessible name', () => {
  it('reads every box in words', () => {
    const name = rowName(
      counted({
        squad: { limit: 25, count: 21, unknown: 0, status: 'ok' },
        foreign: { limit: 4, count: 3, unknown: 2, status: 'maybe' },
        homegrown_club: { limit: 4, count: 2, unknown: 0, status: 'under' },
        loaned_in: { limit: 2, count: 2, unknown: 0, status: 'at' },
      }),
    )

    expect(name).toBe(
      'Registration, opens season settings: ' +
        'Squad 21 of 25, ok; ' +
        'Foreign 3 and 2 unknown of 4, maybe; ' +
        'HG club 2, at least 4, under; ' +
        'Loan in 2 of 2, at the limit',
    )
  })

  it('reads a Squad box with no limit as its count alone', () => {
    expect(rowName(counted())).toBe('Registration, opens season settings: Squad 21')
  })
})
