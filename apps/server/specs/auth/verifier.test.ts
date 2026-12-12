import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { generateKeyPair, SignJWT } from 'jose'
import { JwksUnavailableError } from '@/auth/jwks.ts'
import { createVerifier, type TokenVerifier } from '@/auth/verifier.ts'
import { movableClock } from '../fixtures/clock.ts'
import {
  startTestIssuer,
  strangerKey,
  testConfig,
  unsignedToken,
  type TestIssuer,
} from '../fixtures/testIssuer.ts'

// ADR 0015 §3, through the verifier's one public call. The JWKS cache is
// observed from outside: by how many times the test issuer is fetched.

const START = '2026-11-16T12:00:00Z'
const epoch = (iso: string) => Math.floor(new Date(iso).getTime() / 1000)

let clock: ReturnType<typeof movableClock>
let issuer: TestIssuer
let verifier: TokenVerifier

const advance = (seconds: number) =>
  clock.set(new Date(clock.now().getTime() + seconds * 1000).toISOString())

beforeEach(async () => {
  clock = movableClock(START)
  issuer = await startTestIssuer(clock.now)
  verifier = createVerifier(testConfig(issuer), clock.now)
})

afterEach(async () => {
  await issuer.close()
})

describe('a valid token', () => {
  it('yields its subject', async () => {
    expect(await verifier.verify(await issuer.sign({ sub: 'kp_abc' }))).toBe('kp_abc')
  })

  it('may carry aud as a single string', async () => {
    const token = await issuer.sign({ aud: issuer.audience })
    expect(await verifier.verify(token)).toBe('kp_test_subject')
  })
})

describe('the signature', () => {
  it('refuses alg none', async () => {
    const token = unsignedToken({
      iss: issuer.issuer,
      aud: [issuer.audience],
      sub: 'kp_abc',
      exp: epoch(START) + 900,
    })
    expect(await verifier.verify(token)).toBeUndefined()
  })

  it('refuses HS256, even with a key the attacker chose', async () => {
    const token = await issuer.sign({}, { alg: 'HS256', key: { privateKey: new Uint8Array(32) } })
    expect(await verifier.verify(token)).toBeUndefined()
  })

  it('refuses PS256, an RSA alg other than RS256', async () => {
    const pss = await generateKeyPair('PS256')
    expect(await verifier.verify(await issuer.sign({}, { alg: 'PS256', key: pss }))).toBeUndefined()
  })

  it('refuses a signature from a key the issuer does not publish', async () => {
    const forged = await issuer.sign({}, { key: await strangerKey() })
    expect(await verifier.verify(forged)).toBeUndefined()
  })

  it('refuses a token with no kid', async () => {
    const { privateKey } = await strangerKey()
    const token = await new SignJWT({ sub: 'kp_abc' })
      .setProtectedHeader({ alg: 'RS256' })
      .sign(privateKey)
    expect(await verifier.verify(token)).toBeUndefined()
  })

  it('refuses something that is not a JWT', async () => {
    expect(await verifier.verify('not-a-token')).toBeUndefined()
  })
})

describe('issuer and audience', () => {
  it('refuses another issuer', async () => {
    expect(
      await verifier.verify(await issuer.sign({ iss: 'https://elsewhere.test' })),
    ).toBeUndefined()
  })

  it('refuses a token with no issuer', async () => {
    expect(await verifier.verify(await issuer.sign({ iss: undefined }))).toBeUndefined()
  })

  it('refuses another audience', async () => {
    const token = await issuer.sign({ aud: ['https://api.staging.test.example'] })
    expect(await verifier.verify(token)).toBeUndefined()
  })

  it('matches the audience exactly, not as a prefix', async () => {
    expect(await verifier.verify(await issuer.sign({ aud: `${issuer.audience}/` }))).toBeUndefined()
  })

  it('refuses an audience list that names another API beside this one', async () => {
    const token = await issuer.sign({ aud: [issuer.audience, 'https://api.staging.test.example'] })
    expect(await verifier.verify(token)).toBeUndefined()
  })

  it('refuses an empty audience list', async () => {
    expect(await verifier.verify(await issuer.sign({ aud: [] }))).toBeUndefined()
  })

  it('refuses a token with no audience', async () => {
    expect(await verifier.verify(await issuer.sign({ aud: undefined }))).toBeUndefined()
  })
})

describe('exp and nbf, with 60 s of tolerance', () => {
  it('accepts a token 59 s past exp', async () => {
    const token = await issuer.sign({ exp: epoch(START) - 59 })
    expect(await verifier.verify(token)).toBe('kp_test_subject')
  })

  it('refuses a token 61 s past exp', async () => {
    expect(await verifier.verify(await issuer.sign({ exp: epoch(START) - 61 }))).toBeUndefined()
  })

  it('refuses a token with no exp', async () => {
    expect(await verifier.verify(await issuer.sign({ exp: undefined }))).toBeUndefined()
  })

  it('accepts a token whose nbf is 59 s ahead', async () => {
    const token = await issuer.sign({ nbf: epoch(START) + 59 })
    expect(await verifier.verify(token)).toBe('kp_test_subject')
  })

  it('refuses a token whose nbf is 61 s ahead', async () => {
    expect(await verifier.verify(await issuer.sign({ nbf: epoch(START) + 61 }))).toBeUndefined()
  })
})

describe('sub', () => {
  it('refuses a token with no sub', async () => {
    expect(await verifier.verify(await issuer.sign({ sub: undefined }))).toBeUndefined()
  })

  it('refuses an empty sub', async () => {
    expect(await verifier.verify(await issuer.sign({ sub: '' }))).toBeUndefined()
  })

  it('refuses a sub that is not a string', async () => {
    expect(await verifier.verify(await issuer.sign({ sub: 42 }))).toBeUndefined()
  })
})

describe('the JWKS cache', () => {
  it('fetches nothing until the first token arrives', () => {
    expect(issuer.fetches).toBe(0)
  })

  it('fetches once and serves later tokens from the cache', async () => {
    await verifier.verify(await issuer.sign())
    await verifier.verify(await issuer.sign())
    expect(issuer.fetches).toBe(1)
  })

  it('shares one fetch between concurrent first tokens', async () => {
    const token = await issuer.sign()
    await Promise.all([verifier.verify(token), verifier.verify(token), verifier.verify(token)])
    expect(issuer.fetches).toBe(1)
  })

  it('refetches once Cache-Control max-age has passed', async () => {
    issuer.setCacheControl('public, max-age=60')
    await verifier.verify(await issuer.sign())
    advance(59)
    await verifier.verify(await issuer.sign())
    expect(issuer.fetches).toBe(1)
    advance(2)
    await verifier.verify(await issuer.sign())
    expect(issuer.fetches).toBe(2)
  })

  it('treats no-store as already expired, but still refetches at most every 30 s', async () => {
    issuer.setCacheControl('no-store')
    await verifier.verify(await issuer.sign())
    advance(10)
    expect(await verifier.verify(await issuer.sign())).toBe('kp_test_subject')
    expect(issuer.fetches).toBe(1)
    advance(21)
    await verifier.verify(await issuer.sign())
    expect(issuer.fetches).toBe(2)
  })

  it('keeps keys for ten minutes when the response sends no Cache-Control', async () => {
    issuer.setCacheControl(undefined)
    await verifier.verify(await issuer.sign())
    advance(599)
    await verifier.verify(await issuer.sign())
    expect(issuer.fetches).toBe(1)
    advance(2)
    await verifier.verify(await issuer.sign())
    expect(issuer.fetches).toBe(2)
  })

  it('picks up a rotated key with one refetch', async () => {
    await verifier.verify(await issuer.sign())
    await issuer.rotate()
    advance(30)
    expect(await verifier.verify(await issuer.sign())).toBe('kp_test_subject')
    expect(issuer.fetches).toBe(2)
  })

  it('refetches for an unknown kid at most once per 30 s', async () => {
    await verifier.verify(await issuer.sign())
    const forged = await issuer.sign({}, { kid: 'forged-kid', key: await strangerKey() })

    advance(30)
    for (let i = 0; i < 5; i += 1) expect(await verifier.verify(forged)).toBeUndefined()
    expect(issuer.fetches).toBe(2)

    advance(29)
    expect(await verifier.verify(forged)).toBeUndefined()
    expect(issuer.fetches).toBe(2)

    advance(1)
    expect(await verifier.verify(forged)).toBeUndefined()
    expect(issuer.fetches).toBe(3)
  })

  it('does not refetch for an unknown kid within 30 s of the first fetch', async () => {
    await verifier.verify(await issuer.sign())
    const kid = await issuer.rotate()
    expect(await verifier.verify(await issuer.sign({}, { kid }))).toBeUndefined()
    expect(issuer.fetches).toBe(1)
  })

  it('throws JwksUnavailableError when the first fetch fails, and waits 30 s to retry', async () => {
    issuer.setFailing(true)
    const token = await issuer.sign()
    await expect(verifier.verify(token)).rejects.toBeInstanceOf(JwksUnavailableError)
    await expect(verifier.verify(token)).rejects.toBeInstanceOf(JwksUnavailableError)
    expect(issuer.fetches).toBe(1)

    issuer.setFailing(false)
    advance(30)
    expect(await verifier.verify(token)).toBe('kp_test_subject')
    expect(issuer.fetches).toBe(2)
  })

  it('throws JwksUnavailableError when the issuer cannot be reached at all', async () => {
    const unreachable = createVerifier(
      { ...testConfig(issuer), jwksUrl: 'http://127.0.0.1:1/.well-known/jwks' },
      clock.now,
    )
    await expect(unreachable.verify(await issuer.sign())).rejects.toBeInstanceOf(
      JwksUnavailableError,
    )
  })

  it.each([
    ['not JSON', 'oops'],
    ['JSON with no keys array', '{"keys":"nope"}'],
  ])('throws JwksUnavailableError when the JWKS body is %s', async (_label, body) => {
    issuer.setBody(body)
    await expect(verifier.verify(await issuer.sign())).rejects.toBeInstanceOf(JwksUnavailableError)
  })

  it('ignores keys that are not usable RS256 signing keys', async () => {
    const good = await issuer.jwks()
    const n = good[0]!.n
    issuer.setBody(
      JSON.stringify({
        keys: [
          { kty: 'oct', kid: 'key-1', k: 'AAAA' },
          { kty: 'RSA', kid: 'key-1', use: 'enc', n, e: 'AQAB' },
          { kty: 'RSA', kid: 'key-1', alg: 'RSA-OAEP', n, e: 'AQAB' },
          { kty: 'RSA', n, e: 'AQAB' },
          { kty: 'RSA', kid: 'key-1', e: 'AQAB' },
          { kty: 'RSA', kid: 'key-1', n: 'AA', e: 'AQAB' },
          { kty: 'RSA', kid: 'key-1', n },
        ],
      }),
    )
    expect(await verifier.verify(await issuer.sign())).toBeUndefined()
  })

  it('keeps the good keys when one key in the set is malformed', async () => {
    const good = await issuer.jwks()
    issuer.setBody(JSON.stringify({ keys: [{ kty: 'RSA', kid: 'bad', n: good[0]!.n }, ...good] }))
    expect(await verifier.verify(await issuer.sign())).toBe('kp_test_subject')
  })

  it('keeps serving the cached keys when a refetch after expiry fails', async () => {
    issuer.setCacheControl('max-age=60')
    await verifier.verify(await issuer.sign())
    issuer.setFailing(true)
    advance(61)
    expect(await verifier.verify(await issuer.sign())).toBe('kp_test_subject')
    expect(issuer.fetches).toBe(2)
  })
})
