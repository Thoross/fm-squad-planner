import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import type { TokenVerifier } from '@/auth/verifier.ts'
import { createDb, type Db } from '@/db/client.ts'
import type { RateLimiting } from '@/http/rate-limit.ts'
import { bearerAuth } from '@/http/auth.ts'
import type { AuthedEnv } from '@/http/env.ts'
import { apiHeaders, appWithIssuer } from '../fixtures/authedApp.ts'
import { captureLog } from '../fixtures/captureLog.ts'
import { defaultConfig } from '../fixtures/defaultConfig.ts'
import { startTestIssuer, strangerKey, type TestIssuer } from '../fixtures/testIssuer.ts'

// The bearer step of the API group (ADR 0015 §3–4, ADR 0016 §4), through
// app.request() against the real database as the app role, through PgBouncer,
// with a local test issuer configured the way a real environment is.
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

// A stub route behind the real API stack, echoing what the bearer step set.
const whoami = (api: Hono<AuthedEnv>) => {
  api.get('/whoami', (c) => c.json({ userId: c.get('userId') }))
}

describe.skipIf(!appUrl || !ownerUrl)('the bearer check', () => {
  let db: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const subject = () => {
    const s = `kp_${randomUUID()}`
    subjects.push(s)
    return s
  }
  const app = () => appWithIssuer(db, issuer, { mount: whoami })
  const call = async (token?: string, extra: Record<string, string> = {}) =>
    app().request('/v1/whoami', { headers: { ...apiHeaders(token), ...extra } })

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    issuer = await startTestIssuer()
  })

  afterAll(async () => {
    await owner.query('delete from users where subject = any($1)', [subjects])
    await owner.query('delete from pending_identity_deletions where subject = any($1)', [subjects])
    await owner.end()
    await db.close()
    await issuer.close()
  })

  it('lets a valid token through, with its users.id set for the route', async () => {
    const s = subject()
    const res = await call(await issuer.sign({ sub: s }))
    expect(res.status).toBe(200)
    const { rows } = await owner.query('select id from users where subject = $1', [s])
    expect(await res.json()).toEqual({ userId: rows[0].id })
  })

  it('accepts the scheme in any case', async () => {
    const token = await issuer.sign({ sub: subject() })
    const res = await app().request('/v1/whoami', {
      headers: { ...apiHeaders(), Authorization: `bearer ${token}` },
    })
    expect(res.status).toBe(200)
  })

  describe('gives every failure one identical 401', () => {
    const failures: [string, () => Promise<Response>][] = [
      ['no Authorization header', () => call()],
      ['another scheme', () => call(undefined, { Authorization: 'Basic dXNlcjpwYXNz' })],
      ['an empty bearer', () => call(undefined, { Authorization: 'Bearer ' })],
      ['a malformed token', () => call('not-a-token')],
      [
        'an expired token',
        async () =>
          call(await issuer.sign({ sub: subject(), exp: Math.floor(Date.now() / 1000) - 120 })),
      ],
      [
        'a bad signature',
        async () => call(await issuer.sign({ sub: subject() }, { key: await strangerKey() })),
      ],
      [
        'a wrong iss',
        async () => call(await issuer.sign({ sub: subject(), iss: 'https://x.test' })),
      ],
      [
        'a wrong aud',
        async () => call(await issuer.sign({ sub: subject(), aud: ['https://x.test'] })),
      ],
      [
        'a subject in the deletion outbox',
        async () => {
          const s = subject()
          await owner.query(
            'insert into pending_identity_deletions (subject, requested_at) values ($1, now())',
            [s],
          )
          return call(await issuer.sign({ sub: s }))
        },
      ],
    ]

    let reference: { body: string; headers: [string, string][] }
    const snapshot = async (res: Response) => ({
      body: await res.text(),
      headers: [...res.headers.entries()].sort(),
    })

    beforeAll(async () => {
      const res = await call()
      expect(res.status).toBe(401)
      reference = await snapshot(res)
    })

    it('with the unauthenticated envelope and a bare Bearer challenge', () => {
      expect(JSON.parse(reference.body)).toEqual({
        error: { kind: 'unauthenticated', message: 'authentication required' },
      })
      expect(reference.headers).toContainEqual(['www-authenticate', 'Bearer'])
    })

    it.each(failures)('for %s', async (_label, request) => {
      const res = await request()
      expect(res.status).toBe(401)
      expect(await snapshot(res)).toEqual(reference)
    })
  })

  it('never brings back a subject in the outbox, however often it calls', async () => {
    const s = subject()
    await owner.query(
      'insert into pending_identity_deletions (subject, requested_at) values ($1, now())',
      [s],
    )
    const token = await issuer.sign({ sub: s })
    for (let i = 0; i < 3; i += 1) expect((await call(token)).status).toBe(401)
    const { rows } = await owner.query('select 1 from users where subject = $1', [s])
    expect(rows).toEqual([])
  })

  it('creates no users row for a token that fails verification', async () => {
    const s = subject()
    await call(await issuer.sign({ sub: s, aud: ['https://x.test'] }))
    const { rows } = await owner.query('select 1 from users where subject = $1', [s])
    expect(rows).toEqual([])
  })

  it('runs after the wire check, so an old client gets 426, not 401', async () => {
    const res = await app().request('/v1/whoami', {
      headers: { 'X-Origin-Auth': defaultConfig.originSecrets.current },
    })
    expect(res.status).toBe(426)
  })

  it('runs after CORS, so a listed origin can read the 401', async () => {
    const res = await call(undefined, { Origin: defaultConfig.allowedOrigins[0]! })
    expect(res.status).toBe(401)
    expect(res.headers.get('access-control-allow-origin')).toBe(defaultConfig.allowedOrigins[0])
  })

  it('answers 401 to every token when the environment sets no auth config', async () => {
    const unconfigured = appWithIssuer(db, issuer, { mount: whoami, config: { auth: undefined } })
    const token = await issuer.sign({ sub: subject() })
    const res = await unconfigured.request('/v1/whoami', { headers: apiHeaders(token) })
    expect(res.status).toBe(401)
  })

  it('answers 503 unavailable, not 401, when the issuer keys cannot be read', async () => {
    const down = await startTestIssuer()
    down.setFailing(true)
    try {
      const res = await appWithIssuer(db, down, { mount: whoami }).request('/v1/whoami', {
        headers: apiHeaders(await down.sign({ sub: subject() })),
      })
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({
        error: { kind: 'unavailable', message: 'identity provider unavailable' },
      })
    } finally {
      await down.close()
    }
  })

  it('keeps the subject and the token out of the logs', async () => {
    const { log, lines } = captureLog()
    const s = subject()
    const token = await issuer.sign({ sub: s })
    const logged = appWithIssuer(db, issuer, { mount: whoami, log })
    await logged.request('/v1/whoami', { headers: apiHeaders(token) })
    await logged.request('/v1/whoami', { headers: apiHeaders('not-a-token') })
    const text = JSON.stringify(lines)
    expect(lines.length).toBeGreaterThan(0)
    expect(text).not.toContain(s)
    expect(text).not.toContain(token)
  })
})

// No database: the verifier throws before resolve_user is reached.
describe('the bearer check on an unexpected verifier error', () => {
  it('rethrows it to the error handler instead of answering 401 or 503', async () => {
    const failure = new Error('verifier bug')
    const verifier: TokenVerifier = {
      verify: () => Promise.reject(failure),
      verifyEvent: () => Promise.reject(failure),
    }
    const app = new Hono<AuthedEnv>()
    let caught: unknown
    app.onError((error, c) => {
      caught = error
      return c.text('', 500)
    })
    app.use(bearerAuth(verifier, {} as Db, {} as RateLimiting))
    app.get('/', (c) => c.text('reached'))

    const res = await app.request('/', { headers: { Authorization: 'Bearer some-token' } })

    expect(res.status).toBe(500)
    expect(caught).toBe(failure)
  })
})
