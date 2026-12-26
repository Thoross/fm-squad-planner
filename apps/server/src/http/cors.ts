import type { MiddlewareHandler } from 'hono'
import { cors } from 'hono/cors'

// ADR 0015 §5 and ADR 0020 §2. The guard sits ahead of Hono's cors(): an origin
// off the allowlist skips cors() entirely, so it gets no Access-Control-* headers
// at all, not even on a preflight. Hono's cors() would still send Expose-Headers
// and the preflight headers to an unlisted origin.
const allowMethods = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE']
const allowHeaders = ['Authorization', 'Content-Type', 'FMSP-Wire', 'If-Match', 'If-None-Match']

export function corsGuard(allowedOrigins: readonly string[]): MiddlewareHandler {
  const withCors = cors({
    origin: [...allowedOrigins],
    allowMethods,
    allowHeaders,
    exposeHeaders: ['ETag', 'Retry-After'],
    maxAge: 7200,
    credentials: false,
  })

  return (c, next) => {
    const origin = c.req.header('Origin')
    if (origin === undefined || !allowedOrigins.includes(origin)) return next()
    return withCors(c, next)
  }
}
