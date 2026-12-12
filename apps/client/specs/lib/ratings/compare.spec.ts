// The ratings module is the only place that compares current ability (ADR
// 0012 §2): across scales there is no difference to read, and sorting groups
// first-team above youth, never interleaved.
import { describe, expect, it } from 'vite-plus/test'
import fc from 'fast-check'
import type { CurrentAbilityScale } from '@thoross/fm-squad-planner-shared'
import {
  byCurrentAbility,
  compareCurrentAbility,
  sameCurrentAbility,
} from '#lib/ratings/compare.ts'

const rated = (current_ability_stars: number, current_ability_scale: CurrentAbilityScale) => ({
  current_ability_stars,
  current_ability_scale,
})

describe('comparing current ability', () => {
  it('gives the difference on one scale', () => {
    expect(compareCurrentAbility(rated(4, 'first_team'), rated(2.5, 'first_team'))).toEqual({
      comparable: true,
      difference: 1.5,
    })
    expect(compareCurrentAbility(rated(1, 'youth'), rated(3, 'youth'))).toEqual({
      comparable: true,
      difference: -2,
    })
  })

  it('gives no number across scales', () => {
    expect(compareCurrentAbility(rated(4, 'youth'), rated(2, 'first_team'))).toEqual({
      comparable: false,
    })
  })
})

describe('sorting by current ability', () => {
  it('puts first team above youth, each strongest first', () => {
    const sorted = [
      rated(4.5, 'youth'),
      rated(2, 'first_team'),
      rated(3, 'youth'),
      rated(3.5, 'first_team'),
    ].sort(byCurrentAbility)
    expect(sorted).toEqual([
      rated(3.5, 'first_team'),
      rated(2, 'first_team'),
      rated(4.5, 'youth'),
      rated(3, 'youth'),
    ])
  })

  it('never interleaves the scales', () => {
    const star = fc.integer({ min: 0, max: 10 }).map((halves) => halves / 2)
    const scale = fc.constantFrom<CurrentAbilityScale>('first_team', 'youth')
    fc.assert(
      fc.property(fc.array(fc.tuple(star, scale)), (pairs) => {
        const scales = pairs
          .map(([stars, s]) => rated(stars, s))
          .sort(byCurrentAbility)
          .map((r) => r.current_ability_scale)
        expect(
          scales.indexOf('youth') === -1 ||
            scales.lastIndexOf('first_team') < scales.indexOf('youth'),
        ).toBe(true)
      }),
    )
  })
})

describe('the same current ability', () => {
  it('is the same stars on the same scale', () => {
    expect(sameCurrentAbility(rated(2.5, 'youth'), rated(2.5, 'youth'))).toBe(true)
    expect(sameCurrentAbility(rated(2.5, 'youth'), rated(3, 'youth'))).toBe(false)
  })

  it('is never the same across scales, whatever the stars', () => {
    expect(sameCurrentAbility(rated(2, 'youth'), rated(2, 'first_team'))).toBe(false)
  })
})
