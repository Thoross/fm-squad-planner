import type { Context } from 'hono'

export const bareNotFound = (c: Context, noCache = false) => {
  if (noCache) {
    c.header('Cache-Control', 'no-store')
  }
  return c.body(null, 404)
}
