import type { MiddlewareHandler } from 'hono'
import { WIRE_HEADER, WIRE_VERSION } from '@thoross/fm-squad-planner-shared'
import { errorEnvelope } from './envelope.js'

// ADR 0009 §3. The API accepts min_supported ≤ n ≤ its own. Each release sets
// MIN_SUPPORTED_WIRE deliberately, in code.
export const MIN_SUPPORTED_WIRE = 3

export function wireCheck(): MiddlewareHandler {
  return async (c, next) => {
    const raw = c.req.header(WIRE_HEADER)

    // A missing or unreadable header counts as too old. Reloading fixes it.
    if (raw === undefined || !/^\d+$/.test(raw)) {
      return errorEnvelope(c, 426, 'outdated', 'client wire version is missing')
    }

    const wire = Number(raw)
    if (wire < MIN_SUPPORTED_WIRE) {
      return errorEnvelope(c, 426, 'outdated', 'client wire version is too old')
    }

    // Newer than this API, so a reload cannot fix it. The client holds and retries.
    if (wire > WIRE_VERSION) {
      return errorEnvelope(c, 503, 'unavailable', 'client wire version is newer than the API')
    }

    await next()
  }
}
