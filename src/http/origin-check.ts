import { createHash, timingSafeEqual } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'
import type { OriginSecrets } from './config.js'
import { bareNotFound } from '../utils/notFound.js'
import type { ApiEnv } from './env.js'

// ADR 0013. `run.app` is public, so a request only counts as having come through
// the Worker if it carries the secret. A failure is a bare 404, so a direct
// caller learns nothing about the route. Only after the check passes is
// CF-Connecting-IP trusted. A direct caller could otherwise forge it past the
// per-IP limits.

// Hash both sides to a fixed length first, so the comparison neither leaks the
// secret's content nor its length through timing.
const digest = (value: string) => createHash('sha256').update(value).digest()
const matches = (provided: Buffer, secret: string) => timingSafeEqual(provided, digest(secret))

export function originCheck(secrets: OriginSecrets): MiddlewareHandler<ApiEnv> {
  const accepted = [secrets.current, secrets.previous].filter(
    (secret): secret is string => secret !== undefined && secret.length > 0,
  )

  return async (c, next) => {
    const provided = digest(c.req.header('X-Origin-Auth') ?? '')
    // Check every accepted secret, so the answer takes the same time whichever one matches.
    const ok = accepted.reduce((found, secret) => matches(provided, secret) || found, false)

    if (!ok) {
      return bareNotFound(c)
    }

    c.set('clientIp', c.req.header('CF-Connecting-IP'))
    await next()
  }
}
