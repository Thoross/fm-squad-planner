import { describe, expect, it } from 'vitest'
import {
  currentAbilityLabel,
  currentAbilityText,
  potentialAbilityLabel,
  potentialAbilityText,
  currentAbilityHalves,
  potentialAbilityHalves,
  ratingDisplay,
  roundToHalf,
  starFigure,
} from '#lib/ratings/display.ts'

describe('the current ability text form', () => {
  it.each([
    [3.5, 'youth', '3.5 Y'],
    [4, 'first_team', '4 FT'],
    [5, 'first_team', '5 FT'],
    [0.5, 'youth', '0.5 Y'],
  ] as const)('writes %s on the %s scale as %s', (stars, scale, text) => {
    expect(currentAbilityText(stars, scale)).toBe(text)
  })

  it('writes a stored 0 as 0.5, the value FM draws', () => {
    expect(currentAbilityText(0, 'first_team')).toBe('0.5 FT')
  })
})

describe('a star figure', () => {
  it('writes the stars with no scale, as drawn', () => {
    expect(starFigure(4.5)).toBe('4.5')
    expect(starFigure(0)).toBe('0.5')
  })
})

describe('the potential ability text form', () => {
  it('writes a range as floor–ceiling with an en dash', () => {
    expect(potentialAbilityText(2, 4.5)).toBe('2–4.5')
  })

  it('writes a fixed potential as one number', () => {
    expect(potentialAbilityText(3.5, 3.5)).toBe('3.5')
  })

  it('writes a stored 0 as 0.5 at either end', () => {
    expect(potentialAbilityText(0, 1)).toBe('0.5–1')
    expect(potentialAbilityText(0, 0)).toBe('0.5')
  })

  it('writes 0 to 0.5 as fixed, because both draw as 0.5', () => {
    expect(potentialAbilityText(0, 0.5)).toBe('0.5')
  })
})

describe('the screen-reader labels', () => {
  it('names the scale for current ability', () => {
    expect(currentAbilityLabel(3.5, 'youth')).toBe('Current ability 3.5 of 5 stars, youth scale')
    expect(currentAbilityLabel(4, 'first_team')).toBe(
      'Current ability 4 of 5 stars, first-team scale',
    )
  })

  it('reads a range and a fixed potential', () => {
    expect(potentialAbilityLabel(2, 4.5)).toBe('Potential 2 to 4.5 of 5 stars')
    expect(potentialAbilityLabel(3, 3)).toBe('Potential 3 of 5 stars')
  })

  it('reads a stored 0 as 0.5', () => {
    expect(currentAbilityLabel(0, 'youth')).toBe('Current ability 0.5 of 5 stars, youth scale')
    expect(potentialAbilityLabel(0, 2)).toBe('Potential 0.5 to 2 of 5 stars')
  })
})

describe('half-star rounding', () => {
  it.each([
    [3.3, 3.5],
    [3.2, 3],
    [3.24, 3],
    [3.74, 3.5],
    [3.76, 4],
    [4.9, 5],
    [0.1, 0],
  ])('rounds %s to %s', (value, rounded) => {
    expect(roundToHalf(value)).toBe(rounded)
  })

  it.each([
    [3.25, 3.5],
    [3.75, 4],
    [0.25, 0.5],
    [4.75, 5],
  ])('rounds the tie %s up to %s', (value, rounded) => {
    expect(roundToHalf(value)).toBe(rounded)
  })

  it('leaves half steps alone', () => {
    for (const step of [0, 0.5, 1, 2.5, 5]) {
      expect(roundToHalf(step)).toBe(step)
    }
  })
})

describe('the half stars drawn', () => {
  it('fills current ability gold on the first-team scale and grey on youth', () => {
    expect(currentAbilityHalves(1.5, 'first_team')).toEqual([
      ...Array(3).fill('gold'),
      ...Array(7).fill('empty'),
    ])
    expect(currentAbilityHalves(1, 'youth')).toEqual([
      ...Array(2).fill('youth'),
      ...Array(8).fill('empty'),
    ])
  })

  it('fills potential ability gold to the floor and headroom to the ceiling', () => {
    expect(potentialAbilityHalves(1, 2.5)).toEqual([
      ...Array(2).fill('gold'),
      ...Array(3).fill('headroom'),
      ...Array(5).fill('empty'),
    ])
  })

  it('draws a stored 0 as one gold half', () => {
    expect(potentialAbilityHalves(0, 0)).toEqual(['gold', ...Array(9).fill('empty')])
  })
})

describe('a rating as one value', () => {
  it('gives a current ability its halves, text and label', () => {
    const shown = ratingDisplay({ kind: 'current_ability', stars: 3.5, scale: 'youth' })
    expect(shown.text).toBe('3.5 Y')
    expect(shown.label).toBe('Current ability 3.5 of 5 stars, youth scale')
    expect(shown.halves.filter((h) => h === 'youth')).toHaveLength(7)
  })

  it('gives a potential ability its halves, text and label', () => {
    const shown = ratingDisplay({ kind: 'potential_ability', floor: 2, ceiling: 4.5 })
    expect(shown.text).toBe('2–4.5')
    expect(shown.label).toBe('Potential 2 to 4.5 of 5 stars')
    expect(shown.halves.filter((h) => h === 'headroom')).toHaveLength(5)
  })
})
