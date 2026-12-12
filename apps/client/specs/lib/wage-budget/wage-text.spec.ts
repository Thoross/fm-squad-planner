import { describe, expect, it } from 'vite-plus/test'
import { headroomText, unwagedText, wageText } from '#lib/wage-budget/wage-text.ts'

describe('wageText', () => {
  it('writes a whole amount with FM’s period, grouped in thousands', () => {
    expect(wageText(12500, 'per_week')).toBe('12,500 p/w')
    expect(wageText(1300000, 'per_annum')).toBe('1,300,000 p/a')
  })

  it('rounds a normalised amount to the nearest whole one', () => {
    expect(wageText(1000 / 52, 'per_week')).toBe('19 p/w')
  })
})

describe('headroomText', () => {
  it('names the headroom under the budget', () => {
    expect(headroomText(2000, 'per_week')).toBe('2,000 p/w headroom')
  })

  it('says a bill that meets the budget exactly is on budget', () => {
    expect(headroomText(0, 'per_week')).toBe('On budget, with no headroom')
  })

  it('names an overspend as a positive amount over the budget', () => {
    expect(headroomText(-1000, 'per_annum')).toBe('1,000 p/a over budget')
  })

  it('reads a rounding crumb as on budget, not as a sliver either way', () => {
    expect(headroomText(0.4, 'per_week')).toBe('On budget, with no headroom')
    expect(headroomText(-0.4, 'per_week')).toBe('On budget, with no headroom')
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
