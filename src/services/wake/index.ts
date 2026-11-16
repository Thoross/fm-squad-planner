import { Hono } from 'hono'
import type { Db } from '../../db/client.js'
import type { NeonQuotaReporter } from '../../db/neon-quota.js'
import type { Logger } from '../../logger/index.js'

// GET /v1/wake (ADR 0011 §2). Unauthenticated and data-free: it runs `select 1`
// over the pooled connection, so Neon resumes, and answers 204. A failed query
// answers 503 with no body. The client ignores that result. The origin check and
// CORS come from its route group (src/http/groups.ts), not from this handler.
// A suspended Neon (ADR 0025 §4) is reported as such, not as a failed query.
export const createWake = (db: Db, log: Logger, reportNeonQuota: NeonQuotaReporter) => {
  const wake = new Hono()

  wake.get('/', async (c) => {
    try {
      await db.withAnonymous((tx) => tx.query('select 1'))
      return c.body(null, 204)
    } catch (error) {
      if (!reportNeonQuota(error)) log.error('wake query failed', { kind: 'database' })
      return c.body(null, 503)
    }
  })

  return wake
}
