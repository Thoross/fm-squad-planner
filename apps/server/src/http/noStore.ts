import type { MiddlewareHandler } from 'hono'

// ADR 0009 §2: the data is private and the ETag serves revision checks, not HTTP
// caches. Each route group applies this first, so every response it sends
// carries it, including the bare 404 from the origin check.
export const noStore: MiddlewareHandler = async (c, next) => {
  c.header('Cache-Control', 'no-store')
  await next()
}
