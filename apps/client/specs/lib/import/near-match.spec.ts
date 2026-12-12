// The possible-match hint (ADR 0014 §5): three rules over normalised keys, at
// most one hint, the closest first. Tested against real FM name pairs,
// including pairs that must not hint.
import { describe, expect, it } from 'vite-plus/test'
import {
  MAX_DISTANCE_LONG,
  MAX_DISTANCE_SHORT,
  SHORT_KEY,
  nearMatch,
} from '#lib/import/near-match.ts'
import { MUST_NOT_HINT, SHOULD_HINT } from './near-match.fixture'

const candidate = (name: string) => ({ id: name, name })

describe('nearMatch', () => {
  it.each(SHOULD_HINT)('hints %s → %s', (file, squad) => {
    expect(nearMatch(file, [candidate(squad)])).toBe(squad)
  })

  it.each(MUST_NOT_HINT)('does not hint %s → %s', (file, squad) => {
    expect(nearMatch(file, [candidate(squad)])).toBeNull()
  })

  it('names its thresholds', () => {
    expect([SHORT_KEY, MAX_DISTANCE_SHORT, MAX_DISTANCE_LONG]).toEqual([5, 1, 2])
  })

  it('allows one edit on a short key and two on a longer one', () => {
    expect(nearMatch('Abcde', [candidate('Abxye')])).toBeNull()
    expect(nearMatch('Abcdefg', [candidate('Abxyefg')])).toBe('Abxyefg')
    expect(nearMatch('Abcdefg', [candidate('Axyzefg')])).toBeNull()
  })

  it('counts a swap of two letters as one edit', () => {
    expect(nearMatch('Saka', [candidate('Sakaa'), candidate('Skaa')])).toBe('Sakaa')
    expect(nearMatch('Rcie', [candidate('Rice')])).toBe('Rice')
  })

  it('ignores punctuation', () => {
    expect(nearMatch("N'Golo Kante", [candidate('NGolo Kanté')])).toBe('NGolo Kanté')
  })

  it('gives at most one hint, the lowest edit distance first', () => {
    const hint = nearMatch('John Smyth', [candidate('J. Smyth'), candidate('John Smith')])

    expect(hint).toBe('John Smith')
  })

  it('breaks a tie by name order', () => {
    expect(nearMatch('Jon Smith', [candidate('John Smith'), candidate('Jon Smithe')])).toBe(
      'John Smith',
    )
  })

  it('matches a one-letter token only whole', () => {
    expect(nearMatch('J', [candidate('J Rodriguez')])).toBe('J Rodriguez')
    expect(nearMatch('J', [candidate('Jo Rodriguez')])).toBeNull()
  })

  it('hints nobody when there are no candidates', () => {
    expect(nearMatch('John Smith', [])).toBeNull()
  })
})
