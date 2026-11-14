import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { logger } from './logger/index.js'

const app = createApp(logger)

serve(
  {
    fetch: app.fetch,
    port: 3000,
  },
  (info) => {
    logger.info('server started', { port: info.port })
  },
)
