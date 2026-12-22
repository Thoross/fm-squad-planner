import {
  errors,
  jwtVerify,
  type JWTHeaderParameters,
  type JWTPayload,
  type JWTVerifyOptions,
} from 'jose'
import { createJwks, type Jwks } from './jwks.js'

// ADR 0015 §3. One environment's token check: RS256 only, exactly one issuer,
// an exact audience, exp and nbf with 60 s of tolerance, and a sub. No other
// claim is read. The identity-events webhook shares the keys and their cache.

export type AuthConfig = {
  // The token's `iss`, compared exactly.
  readonly issuer: string
  // The API resource this environment's tokens are minted for.
  readonly audience: string
  readonly jwksUrl: string
}

export const CLOCK_TOLERANCE_S = 60

// The access-token lifetime every Kinde environment is set to (ADR 0015 §2).
// Kinde enforces it through exp. The sweep's outbox purge waits on it (ADR
// 0018 §4), so a change to Kinde's setting is a change to this value.
export const ACCESS_TOKEN_LIFETIME_S = 900

export interface TokenVerifier {
  // The token's subject, or undefined for any token that fails a check. Every
  // failure looks the same to the caller (ADR 0015 §4). Throws
  // JwksUnavailableError when the issuer's keys cannot be read at all.
  verify(token: string): Promise<string | undefined>
  // A webhook event's payload, or undefined if this environment's issuer did not
  // sign it. Kinde's events carry no iss, aud, exp or sub, so only the signature
  // is checked: the caller must check the payload is an event, and a fresh one.
  // Throws as verify does.
  verifyEvent(token: string): Promise<JWTPayload | undefined>
}

// Thrown by the key lookup and caught below: the kid names no published key.
class UnknownKey extends Error {}

export function createVerifier(
  config: AuthConfig,
  now: () => Date,
  jwks: Jwks = createJwks(config.jwksUrl, now),
): TokenVerifier {
  const keyFor = async (header: JWTHeaderParameters) => {
    const key = await jwks.key(header.kid)
    if (key === undefined) throw new UnknownKey()
    return key
  }

  const check = async (token: string, claims: JWTVerifyOptions) => {
    try {
      const { payload } = await jwtVerify(token, keyFor, {
        ...claims,
        algorithms: ['RS256'],
        clockTolerance: CLOCK_TOLERANCE_S,
        currentDate: now(),
      })
      return payload
    } catch (error) {
      if (error instanceof errors.JOSEError || error instanceof UnknownKey) return undefined
      throw error
    }
  }

  return {
    async verify(token) {
      const payload = await check(token, {
        issuer: config.issuer,
        audience: config.audience,
        requiredClaims: ['exp', 'sub'],
      })
      if (payload === undefined) return undefined
      // jose accepts an aud list that merely contains ours. ADR 0015 §3 wants
      // an exact match, so a list must name this API and nothing else.
      if (Array.isArray(payload.aud) && payload.aud.length !== 1) return undefined
      return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : undefined
    },
    verifyEvent: (token) => check(token, {}),
  }
}
