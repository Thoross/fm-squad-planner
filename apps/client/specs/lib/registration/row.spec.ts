import { describe, expect, it } from 'vite-plus/test'
import type { LimitCount, Registration } from '#lib/registration/registration.ts'
import { rowBoxes } from '#lib/registration/row.ts'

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

describe('the registration row’s limits', () => {
  it('always has Squad, with no limit, status or hint when it has no limit', () => {
    expect(rowBoxes(counted())).toEqual([
      {
        key: 'squad',
        name: 'Squad',
        count: 21,
        unknown: 0,
        limit: null,
        minimum: false,
        status: 'unset',
        hint: '',
      },
    ])
  })

  it('has one limit per limit that has a value, in the ADR’s order, with plain-word hints', () => {
    const boxes = rowBoxes(
      counted({
        squad: { limit: 25, count: 18, unknown: 0, status: 'ok' },
        foreign: { limit: 4, count: 3, unknown: 2, status: 'maybe' },
        homegrown_club: { limit: 4, count: 3, unknown: 0, status: 'under' },
        homegrown_nation: { limit: 8, count: 8, unknown: 0, status: 'ok' },
        loaned_in: { limit: 2, count: 2, unknown: 0, status: 'at' },
        loaned_out: { limit: 1, count: 3, unknown: 0, status: 'over' },
      }),
    )

    expect(boxes.map((b) => [b.name, b.minimum, b.status, b.hint])).toEqual([
      ['Squad', false, 'ok', '7 places free'],
      ['Foreign', false, 'maybe', '2 unknown'],
      ['HG club', true, 'broken', '1 short'],
      ['HG nation', true, 'ok', 'Met'],
      ['Loan in', false, 'ok', 'No places free'],
      ['Loan out', false, 'broken', '2 over'],
    ])
  })

  it('says one place in the singular', () => {
    const [squad] = rowBoxes(counted({ squad: { limit: 25, count: 24, unknown: 0, status: 'ok' } }))

    expect(squad.hint).toBe('1 place free')
  })

  it('leaves out a limit set to nothing', () => {
    const boxes = rowBoxes(counted({ foreign: { ...unset, count: 3, unknown: 1 } }))

    expect(boxes.map((b) => b.key)).toEqual(['squad'])
  })
})
