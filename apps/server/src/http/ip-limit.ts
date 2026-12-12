import type { MiddlewareHandler } from 'hono'
import { ipKey } from '../db/rate-counters.js'
import type { Limit, LimitWindow, Refusal } from '../limits.js'
import type { ApiEnv } from './env.js'
import { rateLimited } from './rate-limit.js'

// The unauthenticated groups' limits (ADR 0023 §6): per instance, in memory,
// by CF-Connecting-IP. That header is trusted only after the origin check, so
// the step must sit behind it.
//
// One fixed window for every IP. When it rolls the whole map is dropped, so
// memory holds at most the distinct IPs of one window. With two instances the
// effective limit is twice the figure, which ADR 0023 §1 accepts.

const WINDOW_MS: Record<LimitWindow, number> = {
  minute: 60 * 1000,
  hour: 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
}

export interface IpCounter {
  // Counts one attempt from `ip`, and answers the refusal if it is over.
  hit(ip: string | undefined): Refusal | undefined
  // The refusal for an `ip` that has used its figure up. Counts nothing.
  spent(ip: string | undefined): Refusal | undefined
  // How many IPs the current window holds.
  readonly size: number
}

// Epoch milliseconds are UTC, and every window divides a day, so flooring
// aligns each to the minute, hour or UTC day.
export function createIpCounter(limit: Limit, now: () => Date): IpCounter {
  const length = WINDOW_MS[limit.window]
  let windowStart = Number.NEGATIVE_INFINITY
  let counts = new Map<string, number>()

  // Rolls the window if its time is up, and answers the moment it measured.
  const roll = (): number => {
    const at = now().getTime()
    const start = Math.floor(at / length) * length
    if (start !== windowStart) {
      windowStart = start
      counts = new Map()
    }
    return at
  }
  const refusal = (at: number): Refusal => ({
    reason: limit.reason,
    scope: limit.scope,
    retryAfter: Math.max(1, Math.ceil((windowStart + length - at) / 1000)),
  })

  return {
    hit(ip) {
      const at = roll()
      const key = ipKey(ip)
      const count = (counts.get(key) ?? 0) + 1
      counts.set(key, count)
      return count <= limit.max ? undefined : refusal(at)
    },
    spent(ip) {
      const at = roll()
      return (counts.get(ipKey(ip)) ?? 0) < limit.max ? undefined : refusal(at)
    },
    get size() {
      return counts.size
    },
  }
}

const refuseOn =
  (check: IpCounter['hit']): MiddlewareHandler<ApiEnv> =>
  async (c, next) => {
    const refusal = check(c.get('clientIp'))
    if (refusal !== undefined) return rateLimited(c, refusal)
    await next()
  }

export const ipLimit = (limit: Limit, now: () => Date): MiddlewareHandler<ApiEnv> =>
  refuseOn(createIpCounter(limit, now).hit)

// For a limit on failures: the handler counts them with `hit`, and this step
// refuses an IP that has used its figure up.
export const ipFailureLimit = (failures: IpCounter): MiddlewareHandler<ApiEnv> =>
  refuseOn(failures.spent)
