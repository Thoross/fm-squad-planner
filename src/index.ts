import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { assertSafeRole } from './db/assert-role.js'
import { createDb } from './db/client.js'
import { logger } from './logger/index.js'

const url = process.env.DATABASE_URL
if (!url) {
  logger.error('DATABASE_URL is not set', { kind: 'config' })
  process.exit(1)
}

const db = createDb(url)

// ADR 0016 §1: refuse to serve under a role that bypasses RLS. Exit on failure.
try {
  await assertSafeRole(db)
} catch (error) {
  logger.error('startup assertion failed', { kind: 'role' })
  console.error(error instanceof Error ? error.message : error)
  await db.close()
  process.exit(1)
}

const app = createApp(db, logger)

// Cloud Run tells the container which port to listen on through PORT.
const port = Number(process.env.PORT ?? 8080)

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    logger.info('server started', { port: info.port })
  },
)
