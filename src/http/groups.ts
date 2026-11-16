import { Hono } from 'hono'
import type { Db } from '../db/client.js'
import type { NeonQuotaReporter } from '../db/neon-quota.js'
import type { Logger } from '../logger/index.js'
import { createWake } from '../services/wake/index.js'
import type { AppConfig } from './config.js'
import { corsGuard } from './cors.js'
import { originCheck } from './origin-check.js'
import { noStore } from './noStore.js'
import { wireCheck } from './wire.js'
import { bareNotFound } from '../utils/notFound.js'
import type { ApiEnv } from './env.js'

// Each route group is a sub-app with its own middleware stack, in ADR 0020 §3's
// order. A step is skipped because of where a group is mounted, never because a
// middleware checks the path. The probe has no group: it is mounted bare in
// app.ts so that it runs with no stack at all (ADR 0011).

// wake: origin check → CORS → handler (ADR 0009, ADR 0011).
export const createWakeGroup = (
  db: Db,
  log: Logger,
  config: AppConfig,
  reportNeonQuota: NeonQuotaReporter,
) => {
  const wake = new Hono<ApiEnv>()
  wake.use('*', noStore, originCheck(config.originSecrets), corsGuard(config.allowedOrigins))
  wake.route('/', createWake(db, log, reportNeonQuota))
  // Terminal: an unmatched method or path ends here, so it never reaches the
  // API group's stack below. Without this, POST /v1/wake would get the wire check.
  wake.all('*', (c) => bareNotFound(c))
  return wake
}

// identity events: origin check → handler. No CORS, no FMSP-Wire, no bearer
// (ADR 0020 §3). The webhook handler arrives with ticket 16, so for now the group
// answers only the origin check. Ticket 16 must register its route before the
// catch-all below, or the route will never match.
export const createIdentityEventsGroup = (config: AppConfig) => {
  const events = new Hono<ApiEnv>()
  events.use('*', noStore, originCheck(config.originSecrets))
  events.all('*', (c) => bareNotFound(c))
  return events
}

// API: origin check → CORS → FMSP-Wire → handler. Auth, Group A/C and the
// transaction arrive with later tickets; the stack will grow in this order.
export const createApiGroup = (config: AppConfig) => {
  const api = new Hono<ApiEnv>()
  api.use(
    '*',
    noStore,
    originCheck(config.originSecrets),
    corsGuard(config.allowedOrigins),
    wireCheck(),
  )
  return api
}
