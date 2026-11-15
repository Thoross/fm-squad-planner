import { Hono } from 'hono'
import type { Db } from './db/client.js'
import { createApiGroup, createIdentityEventsGroup, createWakeGroup } from './http/groups.js'
import type { AppConfig } from './http/config.js'
import { unexpectedErrorHandler } from './http/envelope.js'
import { logger as defaultLogger, requestLogger, type Logger } from './logger/index.js'
import probe from './services/probe/index.js'
import { bareNotFound } from './utils/notFound.js'
import type { ApiEnv } from './http/env.js'

// Builds the app without starting a listener. src/index.ts serves it, and tests
// call app.request() on it directly.
//
// `mountApiRoutes` is the seam for routes that are not built yet. Tests use it to
// add a stub route behind the real API stack. Production passes nothing.
export function createApp(
  db: Db,
  config: AppConfig,
  log: Logger = defaultLogger,
  mountApiRoutes?: (api: Hono<ApiEnv>) => void,
): Hono {
  const app = new Hono()

  app.onError(unexpectedErrorHandler(log))
  app.notFound((c) => bareNotFound(c, true))

  // The probe is mounted before the request logger, so /healthz runs with an
  // empty middleware stack (ticket 01). Every route mounted after this is logged.
  app.route('/', probe)

  app.use(requestLogger(log))

  // Order matters. Wake and identity events are mounted first and answer
  // their own routes, so the API group's /v1/* stack never runs for them. The
  // API group is the catch-all for every other /v1 route (ADR 0020 §3).
  app.route('/v1/wake', createWakeGroup(db, log, config))
  app.route('/v1/identity-events', createIdentityEventsGroup(config))

  const api = createApiGroup(config)
  mountApiRoutes?.(api)
  app.route('/v1', api)

  return app
}
