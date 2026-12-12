import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { createIpCounter } from '@/http/ip-limit.ts'
import { BODY_LIMIT, DEFAULT_LIMITS } from '@/limits.ts'
import { createIdentityEvents } from '@/services/identity-events/index.ts'
import { appWithIssuer } from '../../fixtures/authedApp.ts'
import { captureLog } from '../../fixtures/captureLog.ts'
import { movableClock } from '../../fixtures/clock.ts'
import { defaultConfig } from '../../fixtures/defaultConfig.ts'
import {
  startTestIssuer,
  strangerKey,
  unsignedToken,
  type SignOptions,
  type TestIssuer,
} from '../../fixtures/testIssuer.ts'

// POST /v1/identity-events through the whole app, with events signed by a
// local issuer in the shape Kinde documents: no iss, aud, exp or sub.

const NOW = '2102-03-01T12:00:00.000Z'
const IP = '203.0.113.7'

const event = (claims: Record<string, unknown> = {}) => ({
  iss: undefined,
  aud: undefined,
  sub: undefined,
  iat: undefined,
  exp: undefined,
  type: 'user.deleted',
  event_id: 'event_1',
  event_timestamp: NOW,
  source: 'admin',
  timestamp: NOW,
  ...claims,
})
const deletionOf = (id: unknown, claims: Record<string, unknown> = {}) =>
  event({ data: { user: { id, email: 'someone@example.test' } }, ...claims })

// Records the subjects the handler deletes, in place of a database.
const recordingDb = () => {
  const deleted: unknown[] = []
  const db = {
    withAnonymous: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        query: async (_text: string, params: unknown[]) => {
          deleted.push(...params)
          return { rows: [] }
        },
      }),
  } as unknown as Db
  return { db, deleted }
}

describe('POST /v1/identity-events', () => {
  let issuer: TestIssuer

  const setUp = (from: TestIssuer = issuer) => {
    const { db, deleted } = recordingDb()
    const { log, lines } = captureLog()
    const clock = movableClock(NOW)
    const app = appWithIssuer(db, from, { log, now: clock.now })
    const post = (body: string, headers: Record<string, string> = {}) =>
      app.request('/v1/identity-events', {
        method: 'POST',
        headers: {
          'X-Origin-Auth': defaultConfig.originSecrets.current,
          'CF-Connecting-IP': IP,
          'Content-Type': 'application/jwt',
          'webhook-id': 'msg_1',
          ...headers,
        },
        body,
      })
    const send = async (claims: Record<string, unknown>, options?: SignOptions) =>
      post(await from.sign(claims, options))
    return { post, send, deleted, lines, clock }
  }

  beforeAll(async () => {
    issuer = await startTestIssuer()
  })
  afterAll(() => issuer.close())

  it("deletes the event's user and answers 204", async () => {
    const { send, deleted } = setUp()
    const res = await send(deletionOf('kp_gone'))
    expect(res.status).toBe(204)
    expect(deleted).toEqual(['kp_gone'])
    expect([...res.headers.keys()].filter((h) => h.startsWith('access-control-'))).toEqual([])
  })

  it("accepts Kinde's application/json resend of the same JWT", async () => {
    const { post, deleted } = setUp()
    const token = await issuer.sign(deletionOf('kp_gone'))
    const res = await post(`${token}\n`, { 'Content-Type': 'application/json' })
    expect(res.status).toBe(204)
    expect(deleted).toEqual(['kp_gone'])
  })

  it.each(['user.created', 'user.updated', undefined])(
    'acknowledges and ignores a %s event',
    async (type) => {
      const { send, deleted } = setUp()
      expect((await send(deletionOf('kp_kept', { type }))).status).toBe(204)
      expect(deleted).toEqual([])
    },
  )

  it.each([
    [undefined],
    [null],
    [{}],
    [{ user: null }],
    [{ user: { id: 7 } }],
    [{ user: { id: '' } }],
  ])('answers 422 and logs an error for a deletion naming no user (%j)', async (data) => {
    const { send, deleted, lines } = setUp()
    expect((await send(event({ data }))).status).toBe(422)
    expect(deleted).toEqual([])
    expect(lines).toContainEqual(
      expect.objectContaining({ severity: 'ERROR', kind: 'identity_event' }),
    )
  })

  it('logs neither the subject nor the email', async () => {
    const { send, lines } = setUp()
    await send(deletionOf('kp_secret_subject'))
    await send(deletionOf('kp_secret_subject'), { key: await strangerKey() })
    const logged = JSON.stringify(lines)
    expect(logged).not.toContain('kp_secret_subject')
    expect(logged).not.toContain('someone@example.test')
  })

  describe('refuses with 401', () => {
    const refused = async (res: Response, deleted: unknown[]) => {
      expect(res.status).toBe(401)
      expect(await res.json()).toMatchObject({ error: { kind: 'unauthenticated' } })
      expect(deleted).toEqual([])
    }

    it('a bad signature', async () => {
      const { send, deleted, lines } = setUp()
      await refused(await send(deletionOf('kp_x'), { key: await strangerKey() }), deleted)
      expect(lines).not.toContainEqual(expect.objectContaining({ kind: 'identity_event' }))
    })

    it('an unsigned token', async () => {
      const { post, deleted } = setUp()
      await refused(await post(unsignedToken(deletionOf('kp_x'))), deleted)
    })

    it.each(['', 'not a jwt', '{"type":"user.deleted"}'])('a body of %j', async (body) => {
      const { post, deleted } = setUp()
      await refused(await post(body), deleted)
    })

    // Signed by the same keys, but not an event.
    it('an access token', async () => {
      const { post, deleted } = setUp()
      await refused(await post(await issuer.sign()), deleted)
    })

    it.each([
      ['over 24 hours old', '2102-02-28T11:59:59.999Z'],
      ['more than a minute ahead', '2102-03-01T12:01:00.001Z'],
      ['unreadable', 'yesterday'],
      ['not a string', 4171003200000],
      ['missing', undefined],
    ])('a timestamp that is %s', async (_name, timestamp) => {
      const { send, deleted, lines } = setUp()
      await refused(await send(deletionOf('kp_x', { timestamp })), deleted)
      expect(lines).toContainEqual(
        expect.objectContaining({ severity: 'WARNING', kind: 'identity_event' }),
      )
    })
  })

  it.each(['2102-02-28T12:00:00.000Z', '2102-03-01T12:01:00.000Z'])(
    'accepts a timestamp at the edge (%s)',
    async (timestamp) => {
      const { send } = setUp()
      expect((await send(deletionOf('kp_x', { timestamp }))).status).toBe(204)
    },
  )

  it('answers 503, counted as no failure, while the issuer keys cannot be read', async () => {
    const down = await startTestIssuer()
    down.setFailing(true)
    const { send, clock } = setUp(down)
    try {
      for (let i = 0; i <= DEFAULT_LIMITS.identityEvents.max; i++) {
        expect((await send(deletionOf('kp_x'))).status).toBe(503)
      }
      down.setFailing(false)
      clock.set('2102-03-01T12:00:31.000Z')
      expect((await send(deletionOf('kp_x'))).status).toBe(204)
    } finally {
      await down.close()
    }
  })

  it('rethrows any other failure to verify to the error handler', async () => {
    const failure = new Error('verifier bug')
    const fail = () => Promise.reject(failure)
    const { db } = recordingDb()
    const { log } = captureLog()
    const now = () => new Date(NOW)
    const failures = createIpCounter(DEFAULT_LIMITS.identityEvents, now)
    const app = createIdentityEvents(db, { verify: fail, verifyEvent: fail }, failures, log, now)
    let caught: unknown
    app.onError((error, c) => {
      caught = error
      return c.body(null, 500)
    })
    expect((await app.request('/', { method: 'POST', body: 'x' })).status).toBe(500)
    expect(caught).toBe(failure)
  })

  it('refuses every event when no auth config is set', async () => {
    const { db, deleted } = recordingDb()
    const app = appWithIssuer(db, issuer, { config: { auth: undefined } })
    const res = await app.request('/v1/identity-events', {
      method: 'POST',
      headers: { 'X-Origin-Auth': defaultConfig.originSecrets.current },
      body: await issuer.sign(deletionOf('kp_x')),
    })
    expect(res.status).toBe(401)
    expect(deleted).toEqual([])
  })

  describe('the failed-verification limit', () => {
    const { max } = DEFAULT_LIMITS.identityEvents

    it('refuses an IP after 20 failures in a minute, before reading the body', async () => {
      const { post, send, deleted, clock } = setUp()
      for (let i = 0; i < max; i++) expect((await post('forged')).status).toBe(401)

      // Over the body limit too, so a 413 would mean the body step ran first.
      const res = await post('x'.repeat(BODY_LIMIT.identityEvents + 1))
      expect(res.status).toBe(429)
      expect(res.headers.get('Retry-After')).toBe('60')
      expect(await res.json()).toMatchObject({
        error: { kind: 'rate_limited', reason: 'identity_events', scope: 'ip' },
      })
      expect((await post('forged', { 'CF-Connecting-IP': '198.51.100.1' })).status).toBe(401)

      clock.set('2102-03-01T12:01:00.000Z')
      expect((await send(deletionOf('kp_x'))).status).toBe(204)
      expect(deleted).toEqual(['kp_x'])
    })

    it('never counts a verified event', async () => {
      const { send } = setUp()
      for (let i = 0; i <= max; i++) {
        expect((await send(deletionOf(`kp_${i}`))).status).toBe(204)
      }
    })
  })
})

const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl)('POST /v1/identity-events against the database', () => {
  it('removes the account once, and a replayed webhook-id changes nothing', async () => {
    const issuer = await startTestIssuer()
    const db = createDb(appUrl!)
    const owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    const subject = `kp_test_${randomUUID()}`
    const outbox = async () =>
      (await owner.query('select * from pending_identity_deletions where subject = $1', [subject]))
        .rows
    try {
      await owner.query('insert into users (subject) values ($1)', [subject])
      const app = appWithIssuer(db, issuer)
      const body = await issuer.sign(deletionOf(subject, { timestamp: new Date().toISOString() }))
      const post = () =>
        app.request('/v1/identity-events', {
          method: 'POST',
          headers: {
            'X-Origin-Auth': defaultConfig.originSecrets.current,
            'webhook-id': 'msg_replayed',
          },
          body,
        })

      expect((await post()).status).toBe(204)
      expect(
        (await owner.query('select 1 from users where subject = $1', [subject])).rowCount,
      ).toBe(0)
      const first = await outbox()
      expect(first).toHaveLength(1)

      expect((await post()).status).toBe(204)
      expect(await outbox()).toEqual(first)
    } finally {
      await owner.query('delete from users where subject = $1', [subject])
      await owner.query('delete from pending_identity_deletions where subject = $1', [subject])
      await owner.end()
      await db.close()
      await issuer.close()
    }
  })
})
