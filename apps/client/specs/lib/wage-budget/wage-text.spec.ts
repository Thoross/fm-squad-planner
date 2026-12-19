import { describe, expect, it } from 'vite-plus/test'
import {
  isOverBudget,
  shareText,
  unwagedText,
  usedText,
  wageText,
} from '#lib/wage-budget/wage-text.ts'

describe('wageText', () => {
  it('writes a whole amount with the currency and FM’s period, grouped in thousands', () => {
    expect(wageText(12500, 'per_week', 'GBP')).toBe('£12,500 p/w')
    expect(wageText(1300000, 'per_annum', 'EUR')).toBe('€1,300,000 p/a')
  })

  it('rounds a normalised amount to the nearest whole one', () => {
    expect(wageText(1000 / 52, 'per_week', 'GBP')).toBe('£19 p/w')
  })
})

describe('usedText', () => {
  it('says how much of the budget the bill uses, to the whole percent', () => {
    expect(usedText(75550, 85000)).toBe('89% of the wage budget used')
  })

  it('leads with over budget once the bill passes it', () => {
    expect(usedText(75550, 72000)).toBe('Over budget · 105% of the wage budget used')
  })

  it('reads a bill that meets the budget to the whole amount as fully used, not over', () => {
    expect(usedText(85000.4, 85000)).toBe('100% of the wage budget used')
  })

  it('agrees with the summary on a half-unit crumb over the budget', () => {
    expect(isOverBudget(85000 - 85000.5)).toBe(false)
    expect(usedText(85000.5, 85000)).toBe('100% of the wage budget used')
    expect(isOverBudget(85000 - 85001)).toBe(true)
  })

  it('says nothing against a budget of zero', () => {
    expect(usedText(100, 0)).toBeNull()
  })
})

describe('shareText', () => {
  it('writes a share of the bill to one decimal place', () => {
    expect(shareText(11000 / 75550)).toBe('14.6%')
    expect(shareText(0.06)).toBe('6.0%')
  })

  it('says None for a player who adds nothing', () => {
    expect(shareText(null)).toBe('None')
  })
})

describe('unwagedText', () => {
  it('explains the players the total leaves nothing for', () => {
    expect(unwagedText(1)).toBe('1 player has no wage and adds nothing')
    expect(unwagedText(3)).toBe('3 players have no wage and add nothing')
  })

  it('says nothing when every player has a wage', () => {
    expect(unwagedText(0)).toBeNull()
  })
})
