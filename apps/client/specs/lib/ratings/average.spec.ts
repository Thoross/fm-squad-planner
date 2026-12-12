import { describe, expect, it } from 'vite-plus/test'
import { averageAbility } from '#lib/ratings/average.ts'

const rated = (
  current_ability_stars: number,
  current_ability_scale: 'first_team' | 'youth',
  potential_floor: number,
  potential_ceiling: number,
) => ({ current_ability_stars, current_ability_scale, potential_floor, potential_ceiling })

describe('the ability averages', () => {
  it('averages all three figures over the first-team players, with the youth count beside them', () => {
    expect(
      averageAbility([
        rated(3, 'first_team', 3, 4),
        rated(4, 'first_team', 3.5, 5),
        rated(2.5, 'youth', 1, 4.5),
      ]),
    ).toEqual({ count: 2, youth_count: 1, current: 3.5, floor: 3.25, ceiling: 4.5 })
  })

  it('keeps the mean unrounded', () => {
    const average = averageAbility([
      rated(3, 'first_team', 3, 3),
      rated(3, 'first_team', 3, 3),
      rated(4, 'first_team', 4, 4),
    ])
    expect(average.current).toBeCloseTo(10 / 3)
  })

  it('counts a stored 0 as 0, not the half star it draws as', () => {
    expect(
      averageAbility([rated(0, 'first_team', 0, 1), rated(1, 'first_team', 1, 1)]),
    ).toMatchObject({ current: 0.5, floor: 0.5, ceiling: 1 })
  })

  it('is null, never NaN or 0, with no first-team players', () => {
    expect(averageAbility([rated(3, 'youth', 3, 4)])).toEqual({
      count: 0,
      youth_count: 1,
      current: null,
      floor: null,
      ceiling: null,
    })
    expect(averageAbility([])).toEqual({
      count: 0,
      youth_count: 0,
      current: null,
      floor: null,
      ceiling: null,
    })
  })
})
