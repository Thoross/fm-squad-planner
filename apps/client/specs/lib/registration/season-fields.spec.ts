import { describe, expect, it } from 'vite-plus/test'
import type { LimitCount } from '#lib/registration/registration.ts'
import {
  LIMITS,
  TOGGLES,
  exemptionText,
  liveCount,
  toggleText,
} from '#lib/registration/season-fields.ts'

const count = (fields: Partial<LimitCount>): LimitCount => ({
  limit: null,
  count: 0,
  unknown: 0,
  status: 'unset',
  ...fields,
})

describe('the season form’s fields', () => {
  it('lists every limit and every toggle the season stores, once', () => {
    expect(LIMITS.map((l) => l.field)).toEqual([
      'squad_max',
      'foreign_player_max',
      'homegrown_club_min',
      'homegrown_nation_min',
      'loaned_in_max',
      'loaned_out_max',
    ])
    expect(TOGGLES.map((t) => t.field)).toEqual([
      'counts_u21',
      'counts_u18',
      'counts_youth_contract',
      'counts_amateur_contract',
      'counts_loaned_out',
    ])
  })
})

describe('a limit’s live count', () => {
  const foreign = LIMITS.find((l) => l.key === 'foreign')!
  const homegrown = LIMITS.find((l) => l.key === 'homegrown_club')!

  it('shows the unknowns and the status beside a maximum', () => {
    expect(liveCount(foreign, count({ limit: 4, count: 3, unknown: 2, status: 'maybe' }))).toBe(
      '3 counted, 2 unknown · maybe',
    )
  })

  it('reads qualify for a minimum', () => {
    expect(liveCount(homegrown, count({ limit: 4, count: 2, status: 'under' }))).toBe(
      '2 qualify · under',
    )
  })

  it.each([
    ['ok', '5 counted · ok'],
    ['at', '5 counted · at the limit'],
    ['over', '5 counted · over'],
  ] as const)('names %s', (status, text) => {
    expect(liveCount(foreign, count({ limit: 5, count: 5, status }))).toBe(text)
  })

  it('judges nothing with no limit', () => {
    expect(liveCount(foreign, count({ count: 1, unknown: 1 }))).toBe('1 counted, 1 unknown')
  })
})

describe('a toggle’s text', () => {
  it('reads counted while on', () => {
    expect(toggleText(true, ['Ignored'])).toBe('counted')
  })

  it('names who it exempts while off', () => {
    expect(toggleText(false, ['Liam Croft', 'Callum Shaw'])).toBe(
      'exempts 2: Liam Croft, Callum Shaw',
    )
    expect(toggleText(false, [])).toBe('exempts nobody')
  })
})

describe('an exemption’s reasons', () => {
  it('are given in full, comma-separated', () => {
    expect(exemptionText(['u21', 'youth_contract', 'loaned_out'])).toBe(
      'Under 21, youth contract, loaned out',
    )
  })
})
