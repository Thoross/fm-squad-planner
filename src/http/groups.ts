import { Hono } from 'hono'
import type { TokenVerifier } from '../auth/verifier.js'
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
import type { ApiEnv, AuthedEnv } from './env.js'
import { bearerAuth } from './auth.js'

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
// catch-all below, or the route will never match, and should take the app's
// one TokenVerifier (built in app.ts) so both share one JWKS cache.
export const createIdentityEventsGroup = (config: AppConfig) => {
  const events = new Hono<ApiEnv>()
  events.use('*', noStore, originCheck(config.originSecrets))
  events.all('*', (c) => bareNotFound(c))
  return events
}

// API: origin check → CORS → FMSP-Wire → bearer + resolve_user → handler.
// Limits, the body steps and Group A arrive with later tickets, in ADR 0020 §3's
// order.
export const createApiGroup = (config: AppConfig, db: Db, verifier: TokenVerifier | undefined) => {
  const api = new Hono<AuthedEnv>()
  api.use(
    '*',
    noStore,
    originCheck(config.originSecrets),
    corsGuard(config.allowedOrigins),
    wireCheck(),
    bearerAuth(verifier, db),
  )
  return api
}
