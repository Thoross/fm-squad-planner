import { Hono } from 'hono'
import { logger as defaultLogger, requestLogger, type Logger } from './logger/index.js'
import probe from './services/probe/index.js'

// Builds the app without starting a listener. src/index.ts serves it, and tests
// call app.request() on it directly.
export function createApp(log: Logger = defaultLogger): Hono {
  const app = new Hono()

  app.use(requestLogger(log))

  app.get('/', (c) => {
    return c.text('Hello Hono!')
  })

  app.route('/', probe)

  return app
}
