// The budget screen's copy for a wage bill. Pure, so the wording is tested
// apart from the screen.
import type { WagePeriod } from '@thoross/fm-squad-planner-shared'

/** FM's own abbreviations, so a figure is never ambiguous. */
export const PERIOD_ABBREVIATIONS: Record<WagePeriod, string> = {
  per_week: 'p/w',
  per_annum: 'p/a',
}

const WHOLE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })

/** An amount, rounded to a whole one: `12,500`. */
export function wholeText(amount: number): string {
  return WHOLE.format(Math.round(amount))
}

/** An amount, rounded to a whole one, with its period: `12,500 p/w`. */
export function wageText(amount: number, period: WagePeriod): string {
  return `${wholeText(amount)} ${PERIOD_ABBREVIATIONS[period]}`
}

/** Whether the bill passes the budget by a whole amount: a rounding crumb is on budget. */
export function isOverBudget(headroom: number): boolean {
  return Math.round(headroom) < 0
}

/** The whole percent of the budget the bill uses, or `null` against a budget of zero. */
export function usedPercent(total: number, budget: number): number | null {
  return budget <= 0 ? null : Math.round((Math.round(total) / budget) * 100)
}

/** How much of the budget the bill uses, or `null` against a budget of zero. */
export function usedText(total: number, budget: number): string | null {
  const percent = usedPercent(total, budget)
  if (percent === null) {
    return null
  }
  const used = `${percent}% of the wage budget used`
  return isOverBudget(budget - total) ? `Over budget · ${used}` : used
}

const SHARE = new Intl.NumberFormat('en-GB', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

/** A player's share of the bill, `14.6%`, or `None` for one who adds nothing. */
export function shareText(share: number | null): string {
  return share === null ? 'None' : SHARE.format(share)
}

/** The count beside the total that explains a bill that looks low, or `null` with none. */
export function unwagedText(count: number): string | null {
  if (count === 0) {
    return null
  }
  return count === 1
    ? '1 player has no wage and adds nothing'
    : `${count} players have no wage and add nothing`
}
