import { Hono } from 'hono'
import type { Db } from './db/client.js'
import { logger as defaultLogger, requestLogger, type Logger } from './logger/index.js'
import probe from './services/probe/index.js'
import { createWake } from './services/wake/index.js'

// Builds the app without starting a listener. src/index.ts serves it, and tests
// call app.request() on it directly.
export function createApp(db: Db, log: Logger = defaultLogger): Hono {
  const app = new Hono()

  // The probe is mounted before the request logger, so /healthz runs with an
  // empty middleware stack (ticket 01). Every route mounted after this is logged.
  app.route('/', probe)

  app.use(requestLogger(log))

  app.route('/v1', createWake(db, log))

  return app
}
