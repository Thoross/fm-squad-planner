import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose'

// A local stand-in for a Kinde environment: an RS256 key pair and a JWKS served
// over real HTTP. The API is pointed at it through the same three config values
// a real environment sets (issuer, audience, JWKS URL), so nothing in the API
// knows it is under test.

export const TEST_AUDIENCE = 'https://api.test.example'

type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>

export interface TestIssuer {
  readonly issuer: string
  readonly jwksUrl: string
  readonly audience: string
  // How many times the JWKS has been fetched.
  readonly fetches: number
  // Signs a token. Claims default to a valid one for `sub`; pass a claim as
  // undefined to leave it out.
  sign(claims?: Record<string, unknown>, options?: SignOptions): Promise<string>
  // Adds a new signing key to the JWKS, as a rotation does. Returns its kid.
  rotate(): Promise<string>
  // The Cache-Control the JWKS response carries. Undefined sends none.
  setCacheControl(value: string | undefined): void
  // Makes the JWKS answer 500 until switched back.
  setFailing(failing: boolean): void
  // The published public keys, as the JWKS serves them.
  jwks(): Promise<JWK[]>
  // Replaces the JWKS body with raw text until set back to undefined.
  setBody(body: string | undefined): void
  close(): Promise<void>
}

export interface SignOptions {
  // Sign with this key instead of a published one: a forged signature, or a
  // key for another alg.
  readonly key?: { privateKey: CryptoKey | Uint8Array }
  readonly kid?: string
  // Signs with this alg instead of RS256. Pass a key that suits it.
  readonly alg?: string
}

export const testConfig = (issuer: TestIssuer) => ({
  issuer: issuer.issuer,
  audience: issuer.audience,
  jwksUrl: issuer.jwksUrl,
})

export async function startTestIssuer(now: () => Date = () => new Date()): Promise<TestIssuer> {
  const keys: { kid: string; pair: KeyPair; jwk: JWK }[] = []
  let fetches = 0
  let cacheControl: string | undefined = 'max-age=600'
  let failing = false
  let rawBody: string | undefined

  const addKey = async () => {
    const kid = `key-${keys.length + 1}`
    const pair = await generateKeyPair('RS256', { extractable: true })
    const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'RS256', use: 'sig' }
    keys.push({ kid, pair, jwk })
    return kid
  }
  await addKey()

  const server: Server = createServer((req, res) => {
    if (req.url !== '/.well-known/jwks') {
      res.writeHead(404).end()
      return
    }
    fetches += 1
    if (failing) {
      res.writeHead(500).end()
      return
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (cacheControl !== undefined) headers['Cache-Control'] = cacheControl
    res.writeHead(200, headers).end(rawBody ?? JSON.stringify({ keys: keys.map((k) => k.jwk) }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  return {
    issuer: base,
    jwksUrl: `${base}/.well-known/jwks`,
    audience: TEST_AUDIENCE,
    get fetches() {
      return fetches
    },
    async sign(claims = {}, options = {}) {
      const signer = keys.at(-1)!
      const issuedAt = Math.floor(now().getTime() / 1000)
      const payload: Record<string, unknown> = {
        iss: base,
        aud: [TEST_AUDIENCE],
        sub: 'kp_test_subject',
        iat: issuedAt,
        exp: issuedAt + 900,
        ...claims,
      }
      for (const [name, value] of Object.entries(payload)) {
        if (value === undefined) delete payload[name]
      }
      return new SignJWT(payload)
        .setProtectedHeader({ alg: options.alg ?? 'RS256', kid: options.kid ?? signer.kid })
        .sign((options.key ?? signer.pair).privateKey)
    },
    rotate: addKey,
    setCacheControl(value) {
      cacheControl = value
    },
    setFailing(value) {
      failing = value
    },
    jwks: async () => keys.map((k) => k.jwk),
    setBody(value) {
      rawBody = value
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

// A key pair no issuer publishes, for forging a signature.
export const strangerKey = () => generateKeyPair('RS256')

// A token with `alg: none` and no signature, which no verifier may accept.
export function unsignedToken(claims: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`
}
