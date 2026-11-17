import { errors, jwtVerify, type JWTHeaderParameters } from 'jose'
import { createJwks, type Jwks } from './jwks.js'

// ADR 0015 §3. One environment's token check: RS256 only, exactly one issuer,
// an exact audience, exp and nbf with 60 s of tolerance, and a sub. No other
// claim is read. The webhook (ticket 16) reuses this verifier and its cache.

export type AuthConfig = {
  // The token's `iss`, compared exactly.
  readonly issuer: string
  // The API resource this environment's tokens are minted for.
  readonly audience: string
  readonly jwksUrl: string
}

export const CLOCK_TOLERANCE_S = 60

export interface TokenVerifier {
  // The token's subject, or undefined for any token that fails a check. Every
  // failure looks the same to the caller (ADR 0015 §4). Throws
  // JwksUnavailableError when the issuer's keys cannot be read at all.
  verify(token: string): Promise<string | undefined>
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

  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, keyFor, {
          algorithms: ['RS256'],
          issuer: config.issuer,
          audience: config.audience,
          clockTolerance: CLOCK_TOLERANCE_S,
          requiredClaims: ['exp', 'sub'],
          currentDate: now(),
        })
        // jose accepts an aud list that merely contains ours. ADR 0015 §3 wants
        // an exact match, so a list must name this API and nothing else.
        if (Array.isArray(payload.aud) && payload.aud.length !== 1) return undefined
        return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : undefined
      } catch (error) {
        if (error instanceof errors.JOSEError || error instanceof UnknownKey) return undefined
        throw error
      }
    },
  }
}
