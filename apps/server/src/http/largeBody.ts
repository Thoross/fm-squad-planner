import type { MiddlewareHandler } from 'hono'
import { LARGE_BODY } from '../limits.js'
import { errorEnvelope } from './envelope.js'

// ADR 0024 §6. A request with a large body takes one of the instance's slots
// before anything reads its body, and gives it back when the handler is done,
// whether the handler answered or threw. Waiters are served in arrival order.
// One that waits longer than LARGE_BODY.waitMs gets 503 `unavailable` with
// Retry-After, and never held a slot.
//
// Large means a declared Content-Length over LARGE_BODY.threshold. Every other
// request, including a body sent without a length, never waits. Such a body
// cannot be held back here anyway: the body limit in front of this has already
// read it into a buffer of at most the group's limit.
//
// Each call makes its own slots. createApiGroup calls it once, so an instance
// has one set.
export function largeBodySlots(): MiddlewareHandler {
  let free: number = LARGE_BODY.slots
  const waiting: Array<() => void> = []

  // Resolves true once the caller holds a slot, false if it timed out.
  const acquire = (): Promise<boolean> => {
    if (free > 0) {
      free--
      return Promise.resolve(true)
    }
    return new Promise((resolve) => {
      const grant = () => {
        clearTimeout(timer)
        resolve(true)
      }
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(grant), 1)
        resolve(false)
      }, LARGE_BODY.waitMs)
      waiting.push(grant)
    })
  }

  // A freed slot passes straight to the longest waiter, if there is one.
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else free++
  }

  return async (c, next) => {
    if (!isLarge(c.req.raw)) return next()

    if (!(await acquire())) {
      c.header('Retry-After', String(LARGE_BODY.retryAfterSeconds))
      return errorEnvelope(c, 503, 'unavailable', 'too many large requests, retry shortly')
    }
    try {
      await next()
    } finally {
      release()
    }
  }
}

const isLarge = (request: Request): boolean => {
  if (request.body === null || request.headers.has('transfer-encoding')) return false
  return Number(request.headers.get('content-length')) > LARGE_BODY.threshold
}
