import type { Context, Handler, MiddlewareHandler } from 'hono'
import { matchedRoutes } from 'hono/route'
import type { Limit, Limits, Refusal } from '../limits.js'
import type { GlobalLimitSignal } from '../logger/global-limits.js'
import { errorEnvelope } from './envelope.js'

// What every limit-checking step shares, built once per app in app.ts: the
// figures, the clock the windows are placed by, and the global-limit signal.
export interface RateLimiting {
  readonly limits: Limits
  readonly now: () => Date
  readonly signal: GlobalLimitSignal
}

// 429 (ADR 0023 §7). `reason` names the limit and `scope` whose it is, so the
// client can word the refusal, and Retry-After says when the window rolls.
const MESSAGE: Record<Refusal['scope'], string> = {
  account: 'this account is over a rate limit',
  ip: 'too many requests from this address',
  global: 'the service is over a daily limit',
}

export const rateLimited = (c: Context, refusal: Refusal) => {
  c.header('Retry-After', String(refusal.retryAfter))
  return errorEnvelope(c, 429, 'rate_limited', MESSAGE[refusal.scope], {
    reason: refusal.reason,
    scope: refusal.scope,
  })
}

// The account limits a route adds to the general one (ADR 0023 §3). A route
// declares them where it is defined, as its first handler:
//
//   saves.post('/', countedAs('createSave'), handler)
//
// The API group's admission step runs before any route handler, so it reads
// the declarations of the routes the request matched. Nothing matches on a
// path: the route's own registration says what it costs.
export type AccountLimitKey =
  | 'batches'
  | 'createSave'
  | 'capacityCheck'
  | 'passwordChangePerHour'
  | 'passwordChangePerDay'

const declared = new WeakMap<Handler, readonly AccountLimitKey[]>()

export const countedAs = (...keys: AccountLimitKey[]): MiddlewareHandler => {
  const marker: MiddlewareHandler = (_c, next) => next()
  declared.set(marker, keys)
  return marker
}

// Every API-group request takes the general limit, plus what its route declares.
export const accountLimitsFor = (c: Context, limits: Limits): Limit[] => [
  limits.requests,
  ...matchedRoutes(c)
    .flatMap((route) => declared.get(route.handler) ?? [])
    .map((key) => limits[key]),
]
