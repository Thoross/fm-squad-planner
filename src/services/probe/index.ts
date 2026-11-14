import { Hono } from 'hono'

const probe = new Hono().get('/healthz', async (c) => {
  c.status(200)
  return c.json({
    date: new Date().toISOString(),
  })
})

export default probe
