import { afterAll, describe, it, expect, vi } from 'vitest'
import type { Hono } from 'hono'
import { createApp } from '@/app.ts'
import { createLogger } from '@/logger/index.ts'
import type { Db } from '@/db/client.ts'
import { TEST_LIMITS } from '../fixtures/limits.ts'
import { defaultConfig } from '../fixtures/defaultConfig.ts'
import type { AuthedEnv } from '@/http/env.ts'
import { startTestIssuer, testConfig } from '../fixtures/testIssuer.ts'
import { BODY_LIMIT, LARGE_BODY } from '@/limits.ts'

// The pipeline's observable behaviour, through app.request() only. Wake is the
// real unauthenticated route; the API group gets stub routes that the test
// mounts behind its real stack. The bearer step passes on a token from a local
// test issuer; specs/http/auth.test.ts covers that step itself.

const issuer = await startTestIssuer()
afterAll(() => issuer.close())
const bearer = { Authorization: `Bearer ${await issuer.sign()}` }

const CURRENT = 'current-origin-secret'
const PREVIOUS = 'previous-origin-secret'
const LISTED = 'https://example.test'
const UNLISTED = 'https://evil.test'

const config = {
  ...defaultConfig,
  originSecrets: { current: CURRENT, previous: PREVIOUS },
  allowedOrigins: [LISTED],
  auth: testConfig(issuer),
}

const fakeDb = {
  withUser: vi.fn(),
  resolveUser: async () => ({
    kind: 'user',
    userId: '00000000-0000-4000-8000-000000000001',
    refusal: undefined,
  }),
  withAnonymous: async (fn: (tx: { query: () => Promise<unknown> }) => Promise<unknown>) =>
    fn({ query: async () => ({ rows: [] }) }),
  close: vi.fn(),
} as unknown as Db

const quiet = createLogger(() => {})

// The stub API route. It echoes the client IP the origin check trusted, so a
// test can see whether CF-Connecting-IP was accepted.
const stubRoutes = (api: Hono<AuthedEnv>) => {
  api.get('/stub', (c) => c.json({ ok: true, ip: c.get('clientIp') ?? null }))
  api.get('/boom', () => {
    throw new Error('secret internal detail')
  })
  // Reads its body, as a real write does, and answers how many bytes arrived.
  api.post('/echo', async (c) => c.json({ bytes: (await c.req.text()).length }))
  // Holds its request open until the test lets it go.
  api.post('/hold', async (c) => {
    await held.next()
    return c.json({ ok: true })
  })
}

// The /hold stub's gate: each request waits for one release.
const held = (() => {
  const gates: Array<() => void> = []
  let arrived = 0
  return {
    next: () => {
      arrived++
      return new Promise<void>((resolve) => gates.push(resolve))
    },
    arrived: () => arrived,
    releaseAll: () => gates.splice(0).forEach((resolve) => resolve()),
  }
})()

const app = () => createApp(fakeDb, config, quiet, stubRoutes)

const originHeaders = (secret: string = CURRENT) => ({ 'X-Origin-Auth': secret })
const wire = (n: string | number = 3) => ({ 'FMSP-Wire': String(n) })

const corsHeaders = (res: Response) =>
  [...res.headers.keys()].filter((name) => name.startsWith('access-control-'))

describe('origin check', () => {
  it('answers a bare 404 to wake without X-Origin-Auth', async () => {
    const res = await app().request('/v1/wake')
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('')
  })

  it('answers a bare 404 to the API group with a wrong secret', async () => {
    const res = await app().request('/v1/stub', {
      headers: { ...originHeaders('nope'), ...bearer, ...wire() },
    })
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('')
  })

  it('runs before the wire check, so an unauthenticated call gets 404, not 426', async () => {
    const res = await app().request('/v1/stub')
    expect(res.status).toBe(404)
  })

  it('accepts the current secret', async () => {
    const res = await app().request('/v1/wake', { headers: originHeaders(CURRENT) })
    expect(res.status).toBe(204)
  })

  it('accepts the previous secret during rotation', async () => {
    const res = await app().request('/v1/wake', { headers: originHeaders(PREVIOUS) })
    expect(res.status).toBe(204)
  })

  it('leaves the health probe exempt', async () => {
    const res = await app().request('/healthz')
    expect(res.status).toBe(200)
  })

  it('trusts CF-Connecting-IP once the check has passed', async () => {
    const res = await app().request('/v1/stub', {
      headers: { ...originHeaders(), ...bearer, ...wire(), 'CF-Connecting-IP': '203.0.113.7' },
    })
    expect(await res.json()).toMatchObject({ ip: '203.0.113.7' })
  })
})

describe('CORS guard', () => {
  it('sends the exact CORS values to a listed origin', async () => {
    const res = await app().request('/v1/wake', {
      headers: { ...originHeaders(), Origin: LISTED },
    })
    expect(res.headers.get('access-control-allow-origin')).toBe(LISTED)
    expect(res.headers.get('access-control-expose-headers')).toBe('ETag')
    expect(res.headers.get('access-control-allow-credentials')).toBeNull()
    expect(res.headers.get('vary')).toContain('Origin')
  })

  it('sends no CORS headers at all to an unlisted origin', async () => {
    const res = await app().request('/v1/wake', {
      headers: { ...originHeaders(), Origin: UNLISTED },
    })
    expect(res.status).toBe(204)
    expect(corsHeaders(res)).toEqual([])
  })

  it('answers a listed origin preflight 204 with the method, header and max-age values', async () => {
    const res = await app().request('/v1/stub', {
      method: 'OPTIONS',
      headers: {
        ...originHeaders(),
        Origin: LISTED,
        'Access-Control-Request-Method': 'GET',
      },
    })
    expect(res.status).toBe(204)
    // Hono joins list headers with "," and no space. RFC 9110 reads both as the same list.
    const list = (value: string | null) => value?.split(',').map((item) => item.trim())
    expect(list(res.headers.get('access-control-allow-methods'))).toEqual([
      'GET',
      'HEAD',
      'POST',
      'PUT',
      'DELETE',
    ])
    expect(list(res.headers.get('access-control-allow-headers'))).toEqual([
      'Authorization',
      'Content-Type',
      'FMSP-Wire',
      'If-Match',
      'If-None-Match',
    ])
    expect(res.headers.get('access-control-max-age')).toBe('7200')
  })

  it('answers a listed preflight before the wire check, with no FMSP-Wire header', async () => {
    const res = await app().request('/v1/stub', {
      method: 'OPTIONS',
      headers: { ...originHeaders(), Origin: LISTED },
    })
    expect(res.status).toBe(204)
  })

  it('sends no CORS headers on an unlisted preflight', async () => {
    const res = await app().request('/v1/stub', {
      method: 'OPTIONS',
      headers: { ...originHeaders(), Origin: UNLISTED, 'Access-Control-Request-Method': 'GET' },
    })
    expect(corsHeaders(res)).toEqual([])
  })
})

describe('FMSP-Wire check', () => {
  it('answers 426 outdated when the header is missing', async () => {
    const res = await app().request('/v1/stub', { headers: originHeaders() })
    expect(res.status).toBe(426)
    expect(await res.json()).toMatchObject({ error: { kind: 'outdated' } })
  })

  it('answers 426 outdated for a wire older than min_supported', async () => {
    const res = await app().request('/v1/stub', {
      headers: { ...originHeaders(), ...bearer, ...wire(2) },
    })
    expect(res.status).toBe(426)
    expect(await res.json()).toMatchObject({ error: { kind: 'outdated' } })
  })

  it('answers 426 outdated for a header that is not an integer', async () => {
    const res = await app().request('/v1/stub', {
      headers: { ...originHeaders(), ...bearer, ...wire('three') },
    })
    expect(res.status).toBe(426)
  })

  it('lets through the current wire version', async () => {
    const res = await app().request('/v1/stub', {
      headers: { ...originHeaders(), ...bearer, ...wire(3) },
    })
    expect(res.status).toBe(200)
  })

  it('answers 503 unavailable for a wire newer than the API', async () => {
    const res = await app().request('/v1/stub', {
      headers: { ...originHeaders(), ...bearer, ...wire(4) },
    })
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ error: { kind: 'unavailable' } })
  })

  it('is not applied to wake, which has no wire check', async () => {
    const res = await app().request('/v1/wake', { headers: originHeaders() })
    expect(res.status).toBe(204)
  })
})

describe('error envelope and caching', () => {
  it('maps an unexpected error to a detail-free 500 envelope', async () => {
    const res = await app().request('/v1/boom', {
      headers: { ...originHeaders(), ...bearer, ...wire() },
    })
    expect(res.status).toBe(500)
    const body = await res.text()
    expect(JSON.parse(body)).toEqual({
      error: { kind: 'unavailable', message: expect.any(String) },
    })
    expect(body).not.toContain('secret internal detail')
  })

  it('sends Cache-Control: no-store on every response', async () => {
    const responses = [
      await app().request('/healthz'),
      await app().request('/v1/wake'),
      await app().request('/v1/wake', { headers: originHeaders() }),
      await app().request('/v1/stub', { headers: { ...originHeaders(), ...bearer, ...wire(2) } }),
      await app().request('/v1/stub', { headers: { ...originHeaders(), ...bearer, ...wire() } }),
      await app().request('/v1/boom', { headers: { ...originHeaders(), ...bearer, ...wire() } }),
    ]
    for (const res of responses) {
      expect(res.headers.get('cache-control'), `${res.status}`).toBe('no-store')
    }
  })
})

describe('route groups stay terminal', () => {
  it('answers an unmatched method on wake with 404, not the API wire check', async () => {
    const res = await app().request('/v1/wake', { method: 'POST', headers: originHeaders() })
    expect(res.status).toBe(404)
  })

  it('answers identity events with a bare 404 when the origin secret is missing', async () => {
    const res = await app().request('/v1/identity-events', { method: 'POST' })
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('')
  })

  it('answers identity events with 404, not the wire check, when the secret is valid', async () => {
    const res = await app().request('/v1/identity-events', {
      method: 'POST',
      headers: originHeaders(),
    })
    expect(res.status).toBe(404)
  })
})

describe('unconfigured pipeline fails closed', () => {
  const unconfigured = createApp(
    fakeDb,
    { originSecrets: {}, allowedOrigins: [], limits: TEST_LIMITS },
    quiet,
    stubRoutes,
  )

  it('answers every API call with a bare 404 when no origin secret is set', async () => {
    const res = await unconfigured.request('/v1/stub', {
      headers: { ...originHeaders(), ...bearer, ...wire() },
    })
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('')
  })

  it('answers wake with a bare 404 when no origin secret is set', async () => {
    const res = await unconfigured.request('/v1/wake', { headers: originHeaders() })
    expect(res.status).toBe(404)
  })

  it('sends no CORS headers to any origin when the allowlist is empty', async () => {
    const res = await createApp(
      fakeDb,
      { originSecrets: { current: CURRENT }, allowedOrigins: [], limits: TEST_LIMITS },
      quiet,
      stubRoutes,
    ).request('/v1/wake', { headers: { ...originHeaders(), Origin: LISTED } })
    expect(corsHeaders(res)).toEqual([])
  })
})

// A fully authorised API call's headers, for the body specs below.
const api = { ...originHeaders(), ...bearer, ...wire() }

describe('body limits', () => {
  const body = (bytes: number) => 'x'.repeat(bytes)
  const sized = (bytes: number) => ({ 'Content-Length': String(bytes) })

  const expectTooLarge = async (res: Response) => {
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: { kind: 'full', message: expect.any(String) } })
  }

  it('answers 413 full on the API group over 12 MiB, from Content-Length', async () => {
    const bytes = BODY_LIMIT.api + 1
    const res = await app().request('/v1/echo', {
      method: 'POST',
      headers: { ...api, ...sized(bytes) },
      body: body(bytes),
    })
    await expectTooLarge(res)
  })

  it('answers 413 on the API group when an unsized body runs over 12 MiB', async () => {
    const res = await app().request('/v1/echo', {
      method: 'POST',
      headers: api,
      body: body(BODY_LIMIT.api + 1),
    })
    await expectTooLarge(res)
  })

  it('reads a body of exactly 12 MiB on the API group', async () => {
    const res = await app().request('/v1/echo', {
      method: 'POST',
      headers: { ...api, ...sized(BODY_LIMIT.api) },
      body: body(BODY_LIMIT.api),
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ bytes: BODY_LIMIT.api })
  })

  it('checks the session first, so an oversized body with no token gets 401', async () => {
    const bytes = BODY_LIMIT.api + 1
    const res = await app().request('/v1/echo', {
      method: 'POST',
      headers: { ...originHeaders(), ...wire(), ...sized(bytes) },
      body: body(bytes),
    })
    expect(res.status).toBe(401)
  })

  it('answers 413 on identity events over 64 KiB', async () => {
    const bytes = BODY_LIMIT.identityEvents + 1
    const res = await app().request('/v1/identity-events', {
      method: 'POST',
      headers: { ...originHeaders(), ...sized(bytes) },
      body: body(bytes),
    })
    await expectTooLarge(res)
  })

  it('lets 64 KiB through to identity events', async () => {
    const res = await app().request('/v1/identity-events', {
      method: 'POST',
      headers: { ...originHeaders(), ...sized(BODY_LIMIT.identityEvents) },
      body: body(BODY_LIMIT.identityEvents),
    })
    expect(res.status).toBe(404)
  })

  it('runs the origin check first on identity events, so an oversized body gets a bare 404', async () => {
    const bytes = BODY_LIMIT.identityEvents + 1
    const res = await app().request('/v1/identity-events', {
      method: 'POST',
      headers: sized(bytes),
      body: body(bytes),
    })
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('')
  })

  it('puts no limit on wake or the probe', async () => {
    const bytes = BODY_LIMIT.api + 1
    for (const path of ['/v1/wake', '/healthz']) {
      const res = await app().request(path, {
        method: 'POST',
        headers: { ...originHeaders(), ...sized(bytes) },
        body: body(bytes),
      })
      expect(res.status, path).not.toBe(413)
    }
  })
})

describe('large-body slots in the API group', () => {
  const largeBytes = LARGE_BODY.threshold + 1
  const large = { 'Content-Length': String(largeBytes) }
  const post = async (
    instance: Hono,
    path: string,
    headers: Record<string, string>,
    bytes: number = largeBytes,
  ) => instance.request(path, { method: 'POST', headers, body: 'x'.repeat(bytes) })

  it('queues a large body while the slots are full, and nothing else', async () => {
    const instance = app()
    const before = held.arrived()
    const holding = Array.from({ length: LARGE_BODY.slots }, () =>
      post(instance, '/v1/hold', { ...api, ...large }),
    )
    await vi.waitFor(() => expect(held.arrived()).toBe(before + LARGE_BODY.slots))

    // A small write, a read and an unauthenticated large body do not wait.
    expect((await post(instance, '/v1/echo', { ...api, 'Content-Length': '2' }, 2)).status).toBe(
      200,
    )
    expect((await instance.request('/v1/stub', { headers: api })).status).toBe(200)
    const noToken = { ...originHeaders(), ...wire(), ...large }
    expect((await post(instance, '/v1/echo', noToken)).status).toBe(401)

    // A large one waits for a slot.
    let settled = false
    const queued = post(instance, '/v1/hold', { ...api, ...large })
    void queued.then(() => (settled = true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(settled).toBe(false)
    expect(held.arrived()).toBe(before + LARGE_BODY.slots)

    held.releaseAll()
    await vi.waitFor(() => expect(held.arrived()).toBe(before + LARGE_BODY.slots + 1))
    held.releaseAll()
    expect((await queued).status).toBe(200)
    for (const res of await Promise.all(holding)) expect(res.status).toBe(200)
  })

  it('gives each app its own slots', async () => {
    const first = app()
    const before = held.arrived()
    const holding = Array.from({ length: LARGE_BODY.slots }, () =>
      post(first, '/v1/hold', { ...api, ...large }),
    )
    await vi.waitFor(() => expect(held.arrived()).toBe(before + LARGE_BODY.slots))

    const res = await post(app(), '/v1/echo', { ...api, ...large })
    expect(res.status).toBe(200)

    held.releaseAll()
    await Promise.all(holding)
  })
})
