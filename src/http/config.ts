// What the request pipeline needs from its environment. None of these values is
// read by a middleware directly: src/index.ts builds this once and passes it in,
// so the app takes it as an argument and tests can supply their own.
//
// A missing value does not stop the boot. It fails closed at request time: with
// no origin secret every API call gets a bare 404, with no allowed origins no
// browser gets CORS headers, and with any auth value missing every bearer gets
// 401. src/index.ts logs what is missing.

import type { AuthConfig } from '../auth/verifier.js'
import { readLimits, type Limits } from '../limits.js'

export type OriginSecrets = {
  // The secret Cloudflare's Worker sends in X-Origin-Auth (ADR 0013). Unset
  // means no request passes the origin check.
  readonly current?: string
  // Still accepted during a rotation, then removed (ADR 0013).
  readonly previous?: string
}

export type AppConfig = {
  readonly originSecrets: OriginSecrets
  // Exact origins that may call the API from a browser (ADR 0015 §5). Empty
  // means no origin gets CORS headers.
  readonly allowedOrigins: readonly string[]
  // The one issuer, audience and JWKS this environment's tokens are checked
  // against (ADR 0015 §3). A test or the client's conformance CI points these
  // at a local issuer. Undefined unless all three are set.
  readonly auth?: AuthConfig
  // Every rate limit's figure (ADR 0023 §10), read from the environment once.
  readonly limits: Limits
}

const AUTH_VARIABLES = ['AUTH_ISSUER', 'AUTH_AUDIENCE', 'AUTH_JWKS_URL'] as const

const readAuth = (env: NodeJS.ProcessEnv): AuthConfig | undefined => {
  const { AUTH_ISSUER: issuer, AUTH_AUDIENCE: audience, AUTH_JWKS_URL: jwksUrl } = env
  if (!issuer || !audience || !jwksUrl) return undefined
  return { issuer, audience, jwksUrl }
}

const readAllowedOrigins = (env: NodeJS.ProcessEnv): string[] =>
  (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)

// Reads the pipeline's config from the environment. It never throws.
export function readAppConfig(env: NodeJS.ProcessEnv): AppConfig {
  return {
    originSecrets: {
      current: env.ORIGIN_SECRET || undefined,
      previous: env.ORIGIN_SECRET_PREVIOUS || undefined,
    },
    allowedOrigins: readAllowedOrigins(env),
    auth: readAuth(env),
    limits: readLimits(env),
  }
}

// The names of the values the pipeline needs but the environment does not set.
export function missingAppConfig(env: NodeJS.ProcessEnv): string[] {
  const missing: string[] = []
  if (!env.ORIGIN_SECRET) missing.push('ORIGIN_SECRET')
  if (readAllowedOrigins(env).length === 0) missing.push('ALLOWED_ORIGINS')
  for (const name of AUTH_VARIABLES) if (!env[name]) missing.push(name)
  return missing
}
