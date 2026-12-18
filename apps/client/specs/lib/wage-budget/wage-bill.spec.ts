import { describe, expect, it } from 'vite-plus/test'
import { WEEKS_PER_YEAR, inPeriod, wageBill } from '#lib/wage-budget/wage-bill.ts'
import { clubRows } from '#specs/fixtures/clubRows.ts'

const { player: newPlayer, season: newSeason } = clubRows({ age: null })

const weekly = (amount: number) => ({ wage_amount: amount, wage_period: 'per_week' as const })
const yearly = (amount: number) => ({ wage_amount: amount, wage_period: 'per_annum' as const })

const budget = (amount: number, period: 'per_week' | 'per_annum') =>
  newSeason({ wage_budget: amount, wage_budget_period: period })

describe('inPeriod', () => {
  it('keeps an amount already in the period', () => {
    expect(inPeriod(1000, 'per_week', 'per_week')).toBe(1000)
    expect(inPeriod(52000, 'per_annum', 'per_annum')).toBe(52000)
  })

  it('turns a weekly amount into a yearly one over 52 weeks, and back', () => {
    expect(WEEKS_PER_YEAR).toBe(52)
    expect(inPeriod(1000, 'per_week', 'per_annum')).toBe(52000)
    expect(inPeriod(52000, 'per_annum', 'per_week')).toBe(1000)
  })
})

describe('the bill', () => {
  it('sums every player’s wage in the budget’s period', () => {
    const players = [newPlayer('A', weekly(1000)), newPlayer('B', weekly(2500))]

    const bill = wageBill(players, budget(5000, 'per_week'))

    expect(bill.period).toBe('per_week')
    expect(bill.total).toBe(3500)
  })

  it('normalises mixed periods into a yearly budget’s period', () => {
    const players = [newPlayer('Weekly', weekly(1000)), newPlayer('Yearly', yearly(26000))]

    const bill = wageBill(players, budget(100000, 'per_annum'))

    expect(bill.period).toBe('per_annum')
    expect(bill.total).toBe(52000 + 26000)
  })

  it('normalises mixed periods into a weekly budget’s period', () => {
    const players = [newPlayer('Weekly', weekly(1000)), newPlayer('Yearly', yearly(26000))]

    expect(wageBill(players, budget(2000, 'per_week')).total).toBe(1500)
  })

  it('is weekly, with nothing to measure against, while the season has no budget', () => {
    const players = [newPlayer('Yearly', yearly(52000))]

    const bill = wageBill(players, newSeason())

    expect(bill).toMatchObject({ period: 'per_week', total: 1000, budget: null, headroom: null })
  })

  it('is zero for an empty squad', () => {
    expect(wageBill([], budget(1000, 'per_week'))).toMatchObject({ total: 0, headroom: 1000 })
  })
})

describe('players with no wage', () => {
  it('contribute nothing and are counted beside the total, in the order given', () => {
    const paid = newPlayer('Paid', weekly(1000))
    const amateur = newPlayer('Amateur', { contract_type: 'amateur' })
    const youth = newPlayer('Youth', { contract_type: 'youth' })

    const bill = wageBill([amateur, paid, youth], budget(5000, 'per_week'))

    expect(bill.total).toBe(1000)
    expect(bill.unwaged).toEqual([amateur.id, youth.id])
  })

  it('counts a wage of zero as a wage, not as no wage', () => {
    const bill = wageBill([newPlayer('Zero', weekly(0))], budget(5000, 'per_week'))

    expect(bill.unwaged).toEqual([])
  })
})

describe('loaned-out players', () => {
  const owned = newPlayer('Owned', weekly(1000))
  const onLoan = newPlayer('On Loan', { ...weekly(500), ownership: 'on_loan' })
  const out = newPlayer('Out', { ...weekly(2000), ownership: 'loaned_out' })
  const unwagedOut = newPlayer('Unwaged Out', { ownership: 'loaned_out' })
  const squad = [owned, onLoan, out, unwagedOut]

  it('are included by default, and listed', () => {
    const bill = wageBill(squad, budget(5000, 'per_week'))

    expect(bill.total).toBe(3500)
    expect(bill.loaned_out).toEqual([out.id, unwagedOut.id])
    expect(bill.unwaged).toEqual([unwagedOut.id])
  })

  it('are left out when the toggle is off, still listed, and not counted as unwaged', () => {
    const bill = wageBill(squad, budget(5000, 'per_week'), { includeLoanedOut: false })

    expect(bill.total).toBe(1500)
    expect(bill.loaned_out).toEqual([out.id, unwagedOut.id])
    expect(bill.unwaged).toEqual([])
  })
})

describe('against the budget', () => {
  it('has headroom while the bill is under it', () => {
    const bill = wageBill([newPlayer('A', weekly(3000))], budget(5000, 'per_week'))

    expect(bill).toMatchObject({ budget: 5000, headroom: 2000 })
  })

  it('has no headroom when the bill meets it exactly', () => {
    expect(wageBill([newPlayer('A', weekly(5000))], budget(5000, 'per_week')).headroom).toBe(0)
  })

  it('overspends, as a negative headroom, once the bill passes it', () => {
    const bill = wageBill([newPlayer('A', yearly(312000))], budget(5000, 'per_week'))

    expect(bill.total).toBe(6000)
    expect(bill.headroom).toBe(-1000)
  })
})

describe('who the bill is made of', () => {
  it('lists every included player, highest wage first, with their share of the bill', () => {
    const players = [
      newPlayer('Low', weekly(1000)),
      newPlayer('High', yearly(156000)),
      newPlayer('Mid', weekly(2000)),
    ]

    const { rows } = wageBill(players, budget(10000, 'per_week'))

    expect(rows.map((r) => [r.player_id, r.wage, r.share])).toEqual([
      [players[1]!.id, 3000, 0.5],
      [players[2]!.id, 2000, 2000 / 6000],
      [players[0]!.id, 1000, 1000 / 6000],
    ])
  })

  it('puts players with no wage last, in the order given, with no wage and no share', () => {
    const players = [
      newPlayer('None A', { wage_amount: null, wage_period: null }),
      newPlayer('Paid', weekly(500)),
      newPlayer('None B', { wage_amount: null, wage_period: null }),
    ]

    const { rows } = wageBill(players, budget(1000, 'per_week'))

    expect(rows.map((r) => [r.player_id, r.wage, r.share])).toEqual([
      [players[1]!.id, 500, 1],
      [players[0]!.id, null, null],
      [players[2]!.id, null, null],
    ])
  })

  it('gives no share while the bill is zero', () => {
    const players = [newPlayer('Free', weekly(0))]

    expect(wageBill(players, budget(1000, 'per_week')).rows[0]!.share).toBeNull()
  })

  it('leaves out loaned-out players the bill leaves out', () => {
    const out = newPlayer('Out', { ...weekly(900), ownership: 'loaned_out' })
    const players = [newPlayer('Home', weekly(100)), out]

    const { rows } = wageBill(players, budget(1000, 'per_week'), { includeLoanedOut: false })

    expect(rows.map((r) => r.player_id)).toEqual([players[0]!.id])
  })
})
