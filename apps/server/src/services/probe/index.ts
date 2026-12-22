import { Hono } from 'hono'

// The health probe has no middleware stack (ADR 0013, ADR 0011). Its one
// header is set here, not by a middleware, so the probe still runs with none.
// Not /healthz: on run.app, Google answers that path itself with a 404.
const probe = new Hono().get('/health', async (c) => {
  c.header('Cache-Control', 'no-store')
  c.status(200)
  return c.json({
    date: new Date().toISOString(),
  })
})

export default probe
