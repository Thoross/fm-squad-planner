import { ENTITY_SCHEMAS, type Player, type Season } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vitest'
import { WEEKS_PER_YEAR, inPeriod, wageBill } from '#lib/wage-budget/wage-bill.ts'

const CLUB = crypto.randomUUID()

/** An owned player on a weekly wage unless told otherwise. */
function p(name: string, fields: Partial<Player> = {}): Player {
  return ENTITY_SCHEMAS.player.parse({
    id: crypto.randomUUID(),
    club_id: CLUB,
    name,
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
    ...fields,
  })
}

const weekly = (amount: number) => ({ wage_amount: amount, wage_period: 'per_week' as const })
const yearly = (amount: number) => ({ wage_amount: amount, wage_period: 'per_annum' as const })

/** A season with no budget unless given one. */
function s(fields: Partial<Season> = {}): Season {
  return ENTITY_SCHEMAS.season.parse({
    id: crypto.randomUUID(),
    club_id: CLUB,
    label: '2026/27',
    start_date: '2026-07-01',
    end_date: '2027-06-30',
    ...fields,
  })
}

const budget = (amount: number, period: 'per_week' | 'per_annum') =>
  s({ wage_budget: amount, wage_budget_period: period })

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
    const players = [p('A', weekly(1000)), p('B', weekly(2500))]

    const bill = wageBill(players, budget(5000, 'per_week'))

    expect(bill.period).toBe('per_week')
    expect(bill.total).toBe(3500)
  })

  it('normalises mixed periods into a yearly budget’s period', () => {
    const players = [p('Weekly', weekly(1000)), p('Yearly', yearly(26000))]

    const bill = wageBill(players, budget(100000, 'per_annum'))

    expect(bill.period).toBe('per_annum')
    expect(bill.total).toBe(52000 + 26000)
  })

  it('normalises mixed periods into a weekly budget’s period', () => {
    const players = [p('Weekly', weekly(1000)), p('Yearly', yearly(26000))]

    expect(wageBill(players, budget(2000, 'per_week')).total).toBe(1500)
  })

  it('is weekly, with nothing to measure against, while the season has no budget', () => {
    const players = [p('Yearly', yearly(52000))]

    const bill = wageBill(players, s())

    expect(bill).toMatchObject({ period: 'per_week', total: 1000, budget: null, headroom: null })
  })

  it('is zero for an empty squad', () => {
    expect(wageBill([], budget(1000, 'per_week'))).toMatchObject({ total: 0, headroom: 1000 })
  })
})

describe('players with no wage', () => {
  it('contribute nothing and are counted beside the total, in the order given', () => {
    const paid = p('Paid', weekly(1000))
    const amateur = p('Amateur', { contract_type: 'amateur' })
    const youth = p('Youth', { contract_type: 'youth' })

    const bill = wageBill([amateur, paid, youth], budget(5000, 'per_week'))

    expect(bill.total).toBe(1000)
    expect(bill.unwaged).toEqual([amateur.id, youth.id])
  })

  it('counts a wage of zero as a wage, not as no wage', () => {
    const bill = wageBill([p('Zero', weekly(0))], budget(5000, 'per_week'))

    expect(bill.unwaged).toEqual([])
  })
})

describe('loaned-out players', () => {
  const owned = p('Owned', weekly(1000))
  const onLoan = p('On Loan', { ...weekly(500), ownership: 'on_loan' })
  const out = p('Out', { ...weekly(2000), ownership: 'loaned_out' })
  const unwagedOut = p('Unwaged Out', { ownership: 'loaned_out' })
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
    const bill = wageBill([p('A', weekly(3000))], budget(5000, 'per_week'))

    expect(bill).toMatchObject({ budget: 5000, headroom: 2000 })
  })

  it('has no headroom when the bill meets it exactly', () => {
    expect(wageBill([p('A', weekly(5000))], budget(5000, 'per_week')).headroom).toBe(0)
  })

  it('overspends, as a negative headroom, once the bill passes it', () => {
    const bill = wageBill([p('A', yearly(312000))], budget(5000, 'per_week'))

    expect(bill.total).toBe(6000)
    expect(bill.headroom).toBe(-1000)
  })
})
