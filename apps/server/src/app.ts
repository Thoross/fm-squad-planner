import { Hono } from 'hono'
import type { Db } from './db/client.js'
import { createNeonQuotaReporter } from './db/neon-quota.js'
import { createApiGroup, createIdentityEventsGroup, createWakeGroup } from './http/groups.js'
import type { AppConfig } from './http/config.js'
import { errorHandler } from './http/envelope.js'
import { logger as defaultLogger, requestLogger, type Logger } from './logger/index.js'
import { createGlobalLimitSignal } from './logger/global-limits.js'
import { createPager } from './logger/pager.js'
import type { RateLimiting } from './http/rate-limit.js'
import probe from './services/probe/index.js'
import { bareNotFound } from './utils/notFound.js'
import type { AuthedEnv } from './http/env.js'
import { createVerifier } from './auth/verifier.js'
import { createSaves } from './services/saves/index.js'
import { createActiveSave } from './services/active-save/index.js'
import { createCapacityCheck } from './services/capacity-check/index.js'
import { createAccount } from './services/account/index.js'
import { createKindeManagement } from './kinde/management.js'

// Builds the app without starting a listener. src/index.ts serves it, and tests
// call app.request() on it directly.
//
// `mountApiRoutes` is the seam for routes that are not built yet. Tests use it to
// add a stub route behind the real API stack. Production passes nothing.
//
// `now` is the clock behind the instance's log rationing (the pager's UTC day,
// the Neon quota line's 10 minutes) and every rate limit's window. Tests pass
// a clock they can move.
export function createApp(
  db: Db,
  config: AppConfig,
  log: Logger = defaultLogger,
  mountApiRoutes?: (api: Hono<AuthedEnv>) => void,
  now: () => Date = () => new Date(),
): Hono {
  const app = new Hono()

  // Per-instance state: one pager, one quota reporter and one global-limit
  // signal for the app's life.
  const pager = createPager(log, now)
  const reportNeonQuota = createNeonQuotaReporter(pager, now)
  const limiting: RateLimiting = {
    limits: config.limits,
    now,
    signal: createGlobalLimitSignal(pager, now),
  }
  // One token verifier, and so one JWKS cache, for the instance (ADR 0015 §3).
  // Without auth config it is undefined and every bearer is refused.
  const verifier = config.auth && createVerifier(config.auth, now)
  // One Management API client, and so one cached token, for the instance (ADR
  // 0019 §3). Without Kinde config it is undefined.
  const kinde = config.kinde && createKindeManagement(config.kinde, now)

  app.onError(errorHandler(log, reportNeonQuota))
  app.notFound((c) => bareNotFound(c, true))

  // The probe is mounted before the request logger, so /healthz runs with an
  // empty middleware stack (ticket 01). Every route mounted after this is logged.
  app.route('/', probe)

  app.use(requestLogger(log))

  // Order matters. Wake and identity events are mounted first and answer
  // their own routes, so the API group's /v1/* stack never runs for them. The
  // API group is the catch-all for every other /v1 route (ADR 0020 §3).
  app.route('/v1/wake', createWakeGroup(db, log, config, reportNeonQuota, limiting))
  app.route('/v1/identity-events', createIdentityEventsGroup(db, log, config, verifier, limiting))

  const api = createApiGroup(config, db, verifier, limiting)
  api.route('/saves', createSaves(db, limiting))
  api.route('/active-save', createActiveSave(db))
  api.route('/capacity-check', createCapacityCheck(db))
  api.route('/account', createAccount(db, kinde, log))
  mountApiRoutes?.(api)
  app.route('/v1', api)

  return app
}
