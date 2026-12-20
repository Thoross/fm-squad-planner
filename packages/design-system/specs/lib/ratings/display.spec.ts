import { describe, expect, it } from 'vite-plus/test'
import {
  currentAbilityLabel,
  currentAbilityText,
  potentialAbilityLabel,
  potentialAbilityText,
  currentAbilityHalves,
  potentialAbilityHalves,
  averageLabel,
  averageRangeText,
  averageText,
  averagedText,
  notAveragedText,
  oneDecimal,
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

describe("an average's text form", () => {
  it('writes the exact figure to one decimal, and the players it covers', () => {
    expect(averageText(10 / 3, 18)).toBe('avg 3.3 · 18 players')
    expect(averageText(4, 2)).toBe('avg 4.0 · 2 players')
  })

  it('names one player in the singular', () => {
    expect(averageText(2.5, 1)).toBe('avg 2.5 · 1 player')
  })

  it('rounds the figure half up, as it reads', () => {
    expect(averageText(3.25, 4)).toBe('avg 3.3 · 4 players')
    expect(averageText(1.45, 4)).toBe('avg 1.5 · 4 players')
  })

  it('counts the youth players beside the averages', () => {
    expect(notAveragedText(1)).toBe('1 youth player not included.')
    expect(notAveragedText(2)).toBe('2 youth players not included.')
  })

  it('says how many first-team players the averages cover', () => {
    expect(averagedText(17)).toBe('Averaged across 17 first-team players.')
    expect(averagedText(1)).toBe('Averaged across 1 first-team player.')
  })

  it('writes an averaged range to one decimal each end', () => {
    expect(averageRangeText(3.25, 3.7)).toBe('3.3–3.7')
  })

  it('writes any average to one decimal, rounding half up', () => {
    expect(oneDecimal(18.45)).toBe('18.5')
    expect(oneDecimal(56 / 3)).toBe('18.7')
  })

  it('writes a screen-reader label that says what the figure is out of', () => {
    expect(averageLabel(10 / 3, 18)).toBe('Average 3.3 of 5 stars over 18 first-team players')
    expect(averageLabel(2, 1)).toBe('Average 2.0 of 5 stars over 1 first-team player')
  })
})

describe('an average drawn as stars', () => {
  const halves = (value: number) =>
    ratingDisplay({ kind: 'average', value, count: 3 }).halves.filter((h) => h === 'gold').length

  it('fills gold to the nearest half star', () => {
    expect(halves(3.2)).toBe(6)
    expect(halves(3.3)).toBe(7)
  })

  it('rounds a tie up', () => {
    expect(halves(3.25)).toBe(7)
    expect(halves(3.75)).toBe(8)
  })

  it('draws an average of 0 as half a star, as a stored 0 draws', () => {
    expect(halves(0)).toBe(1)
  })

  it('carries the text form and the label', () => {
    expect(ratingDisplay({ kind: 'average', value: 10 / 3, count: 18 })).toMatchObject({
      text: 'avg 3.3 · 18 players',
      label: 'Average 3.3 of 5 stars over 18 first-team players',
    })
  })
})

describe('an averaged potential drawn as stars', () => {
  const potential = (floor: number, ceiling: number) =>
    ratingDisplay({ kind: 'average_potential', floor, ceiling, count: 17 })

  it('fills gold to the floor and headroom to the ceiling, each to the nearest half', () => {
    expect(potential(3.2, 3.7).halves).toEqual([
      ...Array(6).fill('gold'),
      'headroom',
      ...Array(3).fill('empty'),
    ])
  })

  it('carries the range as its text form and label', () => {
    expect(potential(3.2, 3.7)).toMatchObject({
      text: 'avg 3.2–3.7 · 17 players',
      label: 'Average potential 3.2 to 3.7 of 5 stars over 17 first-team players',
    })
  })
})
