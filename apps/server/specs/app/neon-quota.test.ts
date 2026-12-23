import { afterAll, describe, expect, it } from 'vite-plus/test'
import type { Hono } from 'hono'
import { createApp } from '@/app.ts'
import type { Db } from '@/db/client.ts'
import type { AuthedEnv } from '@/http/env.ts'
import { defaultConfig } from '../fixtures/defaultConfig.ts'
import { startTestIssuer, testConfig } from '../fixtures/testIssuer.ts'
import { computeQuotaError, transferQuotaError, unnamedQuotaError } from '../fixtures/neonQuota.ts'
import { captureLog } from '../fixtures/captureLog.ts'
import { movableClock } from '../fixtures/clock.ts'

// ADR 0025 §4 through the whole app: a suspended Neon refuses every connection,
// and the API answers the ordinary unavailable state.

// The bearer step resolves the user first, so a suspended Neon is met there,
// before the route's own query. Tokens come from a local test issuer and never
// expire, since the tests move the app's clock.
const issuer = await startTestIssuer()
afterAll(() => issuer.close())
const config = { ...defaultConfig, auth: testConfig(issuer) }
const token = await issuer.sign({ exp: Math.floor(Date.parse('2100-01-01') / 1000) })

// A Db whose every connection fails the way a suspended Neon refuses one.
const suspendedDb = (error: () => Error = computeQuotaError): Db => ({
  withUser: async () => {
    throw error()
  },
  withAnonymous: async () => {
    throw error()
  },
  resolveUser: async () => {
    throw error()
  },
  close: async () => {},
})

// A stub API route that touches the database, as every real one does.
const stubRoutes = (db: Db) => (api: Hono<AuthedEnv>) => {
  api.get('/stub', async (c) => c.json(await db.withAnonymous(async () => ({ ok: true }))))
}

const api = {
  'X-Origin-Auth': 'current-origin-secret',
  'FMSP-Wire': '5',
  Authorization: `Bearer ${token}`,
}

function setup(error?: () => Error) {
  const time = movableClock('2026-11-15T12:00:00Z')
  const { log, lines } = captureLog(time.now)
  const db = suspendedDb(error)
  const app = createApp(db, config, log, stubRoutes(db), time.now)
  const quotaLines = () => lines.filter((line) => line.message === 'neon_quota_exhausted')
  return { app, lines, quotaLines, at: time.set }
}

describe('a suspended Neon', () => {
  it('answers an API route with 503 and kind unavailable, and no quota detail', async () => {
    const { app } = setup()

    const res = await app.request('/v1/stub', { headers: api })

    expect(res.status).toBe(503)
    const body = (await res.json()) as { error: { kind: string; message: string } }
    expect(body).toEqual({ error: { kind: 'unavailable', message: 'database unavailable' } })
    expect(JSON.stringify(body)).not.toMatch(/quota/i)
  })

  it('logs neon_quota_exhausted with its cause, not an unhandled error', async () => {
    const { app, lines } = setup(transferQuotaError)

    await app.request('/v1/stub', { headers: api })

    expect(lines.filter((line) => line.message === 'unhandled error')).toEqual([])
    expect(lines).toContainEqual({
      time: '2026-11-15T12:00:00.000Z',
      severity: 'ERROR',
      message: 'neon_quota_exhausted',
      kind: 'database',
      cause: 'transfer',
      page: 'neon_quota_exhausted',
    })
  })

  it('still answers wake with a bare 503, and reports the quota there too', async () => {
    const { app, lines, quotaLines } = setup()

    const res = await app.request('/v1/wake', {
      headers: { 'X-Origin-Auth': 'current-origin-secret' },
    })

    expect(res.status).toBe(503)
    expect(await res.text()).toBe('')
    expect(quotaLines()).toHaveLength(1)
    expect(lines.filter((line) => line.message === 'wake query failed')).toEqual([])
  })

  it('logs once per 10 minutes across routes, and pages once per UTC day', async () => {
    const { app, quotaLines, at } = setup()

    await app.request('/v1/stub', { headers: api })
    at('2026-11-15T12:05:00Z')
    await app.request('/v1/wake', { headers: { 'X-Origin-Auth': 'current-origin-secret' } })
    await app.request('/v1/stub', { headers: api })
    expect(quotaLines()).toHaveLength(1)

    at('2026-11-15T12:10:00Z')
    const res = await app.request('/v1/stub', { headers: api })
    expect(res.status).toBe(503)
    expect(quotaLines()).toHaveLength(2)
    expect(quotaLines().map((line) => line.page)).toEqual(['neon_quota_exhausted', undefined])

    at('2026-11-16T00:00:00Z')
    await app.request('/v1/stub', { headers: api })
    expect(quotaLines().map((line) => line.page)).toEqual([
      'neon_quota_exhausted',
      undefined,
      'neon_quota_exhausted',
    ])
  })

  it('treats a 53000 that names no quota as compute', async () => {
    const { app, quotaLines } = setup(unnamedQuotaError)

    const res = await app.request('/v1/stub', { headers: api })

    expect(res.status).toBe(503)
    expect(quotaLines()).toMatchObject([{ cause: 'compute' }])
  })

  it('runs on the real clock when none is passed', async () => {
    const { log, lines } = captureLog()
    const db = suspendedDb()
    const before = Date.now()

    const res = await createApp(db, config, log, stubRoutes(db)).request('/v1/stub', {
      headers: api,
    })

    expect(res.status).toBe(503)
    const line = lines.find((entry) => entry.message === 'neon_quota_exhausted')
    expect(line).toMatchObject({ page: 'neon_quota_exhausted', cause: 'compute' })
    expect(Date.parse(String(line?.time))).toBeGreaterThanOrEqual(before)
  })

  it('leaves every other error a detail-free 500', async () => {
    const { app, lines } = setup(() => new Error('connection refused'))

    const res = await app.request('/v1/stub', { headers: api })

    expect(res.status).toBe(500)
    expect(lines.some((line) => line.message === 'unhandled error')).toBe(true)
    expect(lines.some((line) => line.message === 'neon_quota_exhausted')).toBe(false)
  })
})
