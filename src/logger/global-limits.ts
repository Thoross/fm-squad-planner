import { GLOBAL_LIMIT_SIGNALS, type Limit } from '../limits.js'
import type { Pager } from './pager.js'

// ADR 0023 §2 and §5: a global limit says when it is near and when it is
// refusing. A warning once per UTC day when a day's total passes 80% of the
// figure, and an error at most once an hour while it refuses. Both go through
// the pager, so the first of each signal per UTC day carries `page` (ADR 0026
// §5). The memory is the instance's, like the pager's.

export const GLOBAL_LIMIT_NEAR = 'global_limit_near'
export const GLOBAL_LIMIT_REFUSING = 'global_limit_refusing'

// Reports a global counter's total after a request counted it.
export type GlobalLimitSignal = (limit: Limit, total: number) => void

const utcDay = (date: Date): string => date.toISOString().slice(0, 10)

export function createGlobalLimitSignal(pager: Pager, now: () => Date): GlobalLimitSignal {
  const warnedOn = new Map<string, string>()
  const refusedAt = new Map<string, number>()

  return (limit, total) => {
    const fields = { kind: 'rate_limit', limit: limit.reason, total, max: limit.max }
    const at = now()
    if (total > limit.max) {
      const last = refusedAt.get(limit.name)
      if (last !== undefined && at.getTime() - last < GLOBAL_LIMIT_SIGNALS.refusingEveryMs) return
      refusedAt.set(limit.name, at.getTime())
      pager.log('error', GLOBAL_LIMIT_REFUSING, `global ${limit.reason} limit is refusing`, fields)
    } else if (total > limit.max * GLOBAL_LIMIT_SIGNALS.nearFraction) {
      if (warnedOn.get(limit.name) === utcDay(at)) return
      warnedOn.set(limit.name, utcDay(at))
      pager.log('warning', GLOBAL_LIMIT_NEAR, `global ${limit.reason} limit is near`, fields)
    }
  }
}
