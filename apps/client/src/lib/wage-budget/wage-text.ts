// The budget screen's copy for a wage bill. Pure, so the wording is tested
// apart from the screen.
import type { WagePeriod } from '@thoross/fm-squad-planner-shared'

/** FM's own abbreviations, so a figure is never ambiguous. */
export const PERIOD_ABBREVIATIONS: Record<WagePeriod, string> = {
  per_week: 'p/w',
  per_annum: 'p/a',
}

const WHOLE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })

/** An amount, rounded to a whole one, with its period: `12,500 p/w`. */
export function wageText(amount: number, period: WagePeriod): string {
  return `${WHOLE.format(Math.round(amount))} ${PERIOD_ABBREVIATIONS[period]}`
}

/** What the budget leaves once the bill is paid, or how far the bill passes it. */
export function headroomText(headroom: number, period: WagePeriod): string {
  const whole = Math.round(headroom)
  if (whole === 0) {
    return 'On budget, with no headroom'
  }
  return whole > 0
    ? `${wageText(whole, period)} headroom`
    : `${wageText(-whole, period)} over budget`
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
