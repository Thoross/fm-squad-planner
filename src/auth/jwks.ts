import { importJWK, type CryptoKey, type JWK } from 'jose'

// ADR 0015 §3: the issuer's signing keys, fetched lazily and cached in memory
// for the life of the instance. One cache serves the bearer check and the
// identity-events webhook (ticket 16), so both share the fetch budget below.
//
// The cache honours the response's Cache-Control: max-age, up to an hour. On top of that,
// the issuer is fetched at most once per 30 s, whatever asks: an unknown kid,
// an expired cache or a failed fetch. A forged kid then cannot flood the issuer,
// and a key rotation is picked up within 30 s.

export const REFETCH_FLOOR_MS = 30_000
// Used when the response sends no max-age, matching common JWKS libraries.
export const DEFAULT_MAX_AGE_MS = 10 * 60_000
// The longest the keys are trusted without a refetch, whatever max-age says.
// A key the issuer has removed stays usable until the next fetch, so this
// bounds how long a withdrawn key can still verify a token.
export const MAX_MAX_AGE_MS = 60 * 60_000
const FETCH_TIMEOUT_MS = 5_000

// The issuer could not be read and no keys are cached. This is an outage, not
// a bad token, so the API answers 503, not 401.
export class JwksUnavailableError extends Error {
  override name = 'JwksUnavailableError'
}

export interface Jwks {
  // The verification key for `kid`, or undefined if the issuer publishes none.
  // Throws JwksUnavailableError if no keys have ever been fetched.
  key(kid: string | undefined): Promise<CryptoKey | undefined>
}

// Cache-Control → how long the keys stay fresh, in ms. no-store and no-cache
// mean already stale, so the next use refetches (within the 30 s floor).
export function maxAgeMs(cacheControl: string | null): number {
  if (cacheControl === null) return DEFAULT_MAX_AGE_MS
  const directives = cacheControl
    .toLowerCase()
    .split(',')
    .map((d) => d.trim())
  if (directives.includes('no-store') || directives.includes('no-cache')) return 0
  const maxAge = directives.find((d) => d.startsWith('max-age='))
  if (maxAge === undefined) return DEFAULT_MAX_AGE_MS
  const seconds = maxAge.slice('max-age='.length)
  if (!/^\d+$/.test(seconds)) return DEFAULT_MAX_AGE_MS
  return Math.min(Number(seconds) * 1000, MAX_MAX_AGE_MS)
}

// jose refuses RS256 with a shorter modulus, but only when it verifies, as a
// TypeError. Such a key is dropped here instead, like any other unusable key.
const MIN_MODULUS_BITS = 2048

// Only RS256 signing keys are kept. A key marked for encryption, for another
// alg, of another type, with no kid or with a short modulus can never verify a
// token here.
const isSigningKey = (jwk: JWK): jwk is JWK & { kid: string; n: string } =>
  jwk.kty === 'RSA' &&
  typeof jwk.kid === 'string' &&
  typeof jwk.n === 'string' &&
  Buffer.from(jwk.n, 'base64url').length * 8 >= MIN_MODULUS_BITS &&
  (jwk.use === undefined || jwk.use === 'sig') &&
  (jwk.alg === undefined || jwk.alg === 'RS256')

// One malformed key does not cost the rest of the set.
const importKey = (jwk: JWK) =>
  importJWK(jwk, 'RS256').then(
    (key) => key as CryptoKey,
    () => undefined,
  )

async function fetchKeys(url: string): Promise<{ keys: Map<string, CryptoKey>; ttl: number }> {
  const res = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`JWKS answered ${res.status}`)
  const body = (await res.json()) as { keys?: unknown }
  if (!Array.isArray(body.keys)) throw new Error('JWKS has no keys array')

  const keys = new Map<string, CryptoKey>()
  for (const jwk of body.keys as JWK[]) {
    if (!isSigningKey(jwk)) continue
    const key = await importKey(jwk)
    if (key !== undefined) keys.set(jwk.kid, key)
  }
  return { keys, ttl: maxAgeMs(res.headers.get('Cache-Control')) }
}

export function createJwks(url: string, now: () => Date): Jwks {
  let keys: Map<string, CryptoKey> | undefined
  let freshUntil = 0
  let lastAttempt = -Infinity
  // Concurrent callers share one fetch.
  let inflight: Promise<void> | undefined

  const mayFetch = () => now().getTime() - lastAttempt >= REFETCH_FLOOR_MS

  const refresh = () => {
    inflight ??= (async () => {
      lastAttempt = now().getTime()
      try {
        const fetched = await fetchKeys(url)
        keys = fetched.keys
        freshUntil = now().getTime() + fetched.ttl
      } catch {
        // Keep whatever is cached. The 30 s floor spaces out the retries.
      } finally {
        inflight = undefined
      }
    })()
    return inflight
  }

  return {
    async key(kid) {
      if (inflight) await inflight
      const stale = keys === undefined || now().getTime() >= freshUntil
      if (stale && mayFetch()) await refresh()
      if (keys === undefined) throw new JwksUnavailableError('the issuer JWKS is unavailable')
      if (kid === undefined) return undefined

      if (!keys.has(kid) && mayFetch()) await refresh()
      return keys.get(kid)
    },
  }
}
