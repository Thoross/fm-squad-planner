// The API's process entrypoint. Only wiring lives here, so it is left out of
// coverage. The boot itself is src/server.ts, which the specs cover.
import { logger } from './logger/index.js'
import { startServer } from './server.js'

try {
  await startServer(process.env, logger)
} catch {
  // startServer has already logged why.
  process.exit(1)
}
