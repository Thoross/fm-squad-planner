// The wage bill (design note, Wage budget tracker): a club's players' wages
// against one season's wage budget. Pure: no Svelte, no storage. The budget
// screen holds it as a `$derived` over the active club's players and the
// active season, so it is a full recompute on every change.
import type { Player, Season, WagePeriod } from '@thoross/fm-squad-planner-shared'

export type PlayerId = Player['id']

/** How many weeks a yearly wage is paid over. */
export const WEEKS_PER_YEAR = 52

/** The period the bill is in while the season has no budget to set one. */
const DEFAULT_PERIOD: WagePeriod = 'per_week'

export interface WageBill {
  /** The budget's period, which every wage is normalised into. */
  readonly period: WagePeriod
  /** Every wage the bill includes, in `period`. Unrounded. */
  readonly total: number
  /** The season's wage budget, or `null` while it has none. */
  readonly budget: number | null
  /** `budget - total`: below zero is an overspend. `null` with no budget. */
  readonly headroom: number | null
  /** Included players with no wage, in the order given. They add nothing. */
  readonly unwaged: readonly PlayerId[]
  /** Every loaned-out player, in the order given, whether the bill includes them or not. */
  readonly loaned_out: readonly PlayerId[]
  /** Who the bill is made of: every included player, highest wage first, unwaged last. */
  readonly rows: readonly BillRow[]
}

export interface BillRow {
  readonly player_id: PlayerId
  /** The wage in the bill's `period`, or `null` with none. Unrounded. */
  readonly wage: number | null
  /** The wage's fraction of `total`, or `null` with no wage or a bill of zero. */
  readonly share: number | null
}

export interface WageBillOptions {
  /** Whether loaned-out players' wages count. On by default. */
  readonly includeLoanedOut?: boolean
}

/** An amount in one period, in another. */
export function inPeriod(amount: number, from: WagePeriod, to: WagePeriod): number {
  if (from === to) {
    return amount
  }
  return to === 'per_annum' ? amount * WEEKS_PER_YEAR : amount / WEEKS_PER_YEAR
}

/** The bill for `players` against `season`'s budget. */
export function wageBill(
  players: readonly Player[],
  season: Season,
  { includeLoanedOut = true }: WageBillOptions = {},
): WageBill {
  const budget = season.wage_budget_period === null ? null : season.wage_budget
  const period = budget === null ? DEFAULT_PERIOD : season.wage_budget_period!
  let total = 0
  const waged: { player_id: PlayerId; wage: number }[] = []
  const unwaged: PlayerId[] = []
  const loanedOut: PlayerId[] = []
  for (const player of players) {
    const out = player.ownership === 'loaned_out'
    if (out) {
      loanedOut.push(player.id)
    }
    if (out && !includeLoanedOut) {
      continue
    }
    // Group A never stores an amount without its period.
    if (player.wage_amount === null || player.wage_period === null) {
      unwaged.push(player.id)
    } else {
      const wage = inPeriod(player.wage_amount, player.wage_period, period)
      waged.push({ player_id: player.id, wage })
      total += wage
    }
  }
  return {
    period,
    total,
    budget,
    headroom: budget === null ? null : budget - total,
    unwaged,
    loaned_out: loanedOut,
    rows: [
      ...waged
        .sort((a, b) => b.wage - a.wage)
        .map((r) => ({ ...r, share: total === 0 ? null : r.wage / total })),
      ...unwaged.map((id) => ({ player_id: id, wage: null, share: null })),
    ],
  }
}
