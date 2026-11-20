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
  // How many IPs the current window holds.
  readonly size: number
}

// Epoch milliseconds are UTC, and every window divides a day, so flooring
// aligns each to the minute, hour or UTC day.
export function createIpCounter(limit: Limit, now: () => Date): IpCounter {
  const length = WINDOW_MS[limit.window]
  let windowStart = Number.NEGATIVE_INFINITY
  let counts = new Map<string, number>()

  return {
    hit(ip) {
      const at = now().getTime()
      const start = Math.floor(at / length) * length
      if (start !== windowStart) {
        windowStart = start
        counts = new Map()
      }
      const key = ipKey(ip)
      const count = (counts.get(key) ?? 0) + 1
      counts.set(key, count)
      if (count <= limit.max) return undefined
      return {
        reason: limit.reason,
        scope: limit.scope,
        retryAfter: Math.max(1, Math.ceil((start + length - at) / 1000)),
      }
    },
    get size() {
      return counts.size
    },
  }
}

export function ipLimit(limit: Limit, now: () => Date): MiddlewareHandler<ApiEnv> {
  const counter = createIpCounter(limit, now)
  return async (c, next) => {
    const refusal = counter.hit(c.get('clientIp'))
    if (refusal !== undefined) return rateLimited(c, refusal)
    await next()
  }
}
