import type { Context, MiddlewareHandler } from 'hono'
import { JwksUnavailableError } from '../auth/jwks.js'
import type { TokenVerifier } from '../auth/verifier.js'
import type { Db } from '../db/client.js'
import type { AuthedEnv } from './env.js'
import { errorEnvelope } from './envelope.js'

// The API group's bearer step (ADR 0015 §3–4, ADR 0016 §4): verify the token,
// then resolve its subject to users.id in resolve_user's own transaction, before
// any withUser. The handler then reads the caller from c.get('userId').
//
// Every refusal is the same 401: no token, a bad one, and a subject in the
// deletion outbox look alike, so the answer reveals nothing about which
// accounts are being deleted. Neither the token nor the subject is logged.

const BEARER = /^Bearer +(\S+)$/i

const unauthenticated = (c: Context) => {
  c.header('WWW-Authenticate', 'Bearer')
  return errorEnvelope(c, 401, 'unauthenticated', 'authentication required')
}

// `verifier` is undefined when the environment sets no auth config. Every
// bearer is then refused, which is the fail-closed reading of a missing value.
export function bearerAuth(
  verifier: TokenVerifier | undefined,
  db: Db,
): MiddlewareHandler<AuthedEnv> {
  return async (c, next) => {
    const token = BEARER.exec(c.req.header('Authorization') ?? '')?.[1]
    if (token === undefined || verifier === undefined) return unauthenticated(c)

    let subject: string | undefined
    try {
      subject = await verifier.verify(token)
    } catch (error) {
      // The issuer is down and no keys are cached. That is an outage, not a bad
      // token: a 401 here would sign every user out.
      if (error instanceof JwksUnavailableError) {
        return errorEnvelope(c, 503, 'unavailable', 'identity provider unavailable')
      }
      throw error
    }
    if (subject === undefined) return unauthenticated(c)

    const userId = await db.resolveUser(subject)
    if (userId === null) return unauthenticated(c)

    c.set('userId', userId)
    await next()
  }
}
