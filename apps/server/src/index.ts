// The API's process entrypoint. Only wiring lives here, so it is left out of
// coverage. The boot itself is src/server.ts, which the specs cover.
import { withBundle } from './bundle.js'
import { logger } from './logger/index.js'
import { BootError, startServer } from './server.js'

try {
  await startServer(withBundle(process.env), logger)
} catch (error) {
  // startServer logs its own failures. A bad bundle fails before it runs.
  if (!(error instanceof BootError))
    logger.error('the secret bundle is unreadable', { kind: 'config' })
  process.exit(1)
}
