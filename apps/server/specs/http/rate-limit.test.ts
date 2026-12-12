import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { DEFAULT_LIMITS, type Limit, type Limits } from '@/limits.ts'
import { apiHeaders, appWithIssuer } from '../fixtures/authedApp.ts'
import { captureLog } from '../fixtures/captureLog.ts'
import { movableClock } from '../fixtures/clock.ts'
import { TEST_LIMITS, withMax } from '../fixtures/limits.ts'
import { newSave } from '../fixtures/saveDocument.ts'
import { startTestIssuer, type TestIssuer } from '../fixtures/testIssuer.ts'

// The rate limits as a client meets them (ADR 0023): through the whole app, on
// a clock the spec moves. The clock places every window, so each spec runs in
// a minute or day of its own in the next century, and the token issuer signs
// on the same clock. A limit whose counter has a global row gets a counter
// name of the spec's own, so specs never share one.
const appUrl = process.env.PGBOUNCER_APP_URL
const ownerUrl = process.env.TEST_DATABASE_URL

const ORIGIN = 'https://example.test'
const MiB = 1024 * 1024

// The figure-sized specs make up to 121 requests each, which under coverage
// and a parallel suite outlasts vitest's default 5 s.
describe.skipIf(!appUrl || !ownerUrl)('rate limits on the API group', { timeout: 60_000 }, () => {
  let db: Db
  let owner: pg.Client
  const clock = movableClock('2102-01-01T00:00:00Z')
  let issuer: TestIssuer
  const subjects: string[] = []
  const names: string[] = []

  // A counter name of the spec's own.
  const own = (limit: Limit, max: number): Limit => {
    const name = `spec_${limit.name}_${randomUUID()}`
    names.push(name)
    return { ...withMax(limit, max), name }
  }

  const app = (limits: Partial<Limits> = {}, log = captureLog(clock.now).log) =>
    appWithIssuer(db, issuer, {
      now: clock.now,
      log,
      config: { limits: { ...TEST_LIMITS, ...limits } },
    })

  type App = ReturnType<typeof app>
  type Init = { method?: string; body?: unknown; headers?: Record<string, string> }

  // A caller with a subject of its own. Each request carries a token signed
  // at the clock's current time, so moving the clock never expires it.
  const caller = (target: App, subject = `kp_${randomUUID()}`) => {
    subjects.push(subject)
    return async (path: string, init: Init = {}) =>
      target.request(path, {
        method: init.method ?? 'GET',
        headers: {
          ...apiHeaders(await issuer.sign({ sub: subject })),
          Origin: ORIGIN,
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...init.headers,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      })
  }

  const times = async (n: number, call: () => Promise<Response>) => {
    const statuses: number[] = []
    for (let i = 0; i < n; i++) statuses.push((await call()).status)
    return statuses
  }

  const expectRefusal = async (
    res: Response,
    reason: string,
    scope: string,
    retryAfter: number,
  ) => {
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe(String(retryAfter))
    // CORS came first, so a browser can read the refusal.
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({
      error: { kind: 'rate_limited', reason, scope, message: expect.any(String) },
    })
  }

  const createBody = () => ({ batch_id: randomUUID(), document: newSave() })

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    issuer = await startTestIssuer(clock.now)
  })

  afterAll(async () => {
    await owner.query('delete from users where subject = any($1)', [subjects])
    const { rows } = await owner.query<{ id: string }>(
      'select id::text from users where subject = any($1)',
      [subjects],
    )
    expect(rows).toEqual([])
    await owner.query(
      `delete from rate_counters where limit_name = any($1) or window_start > '2100-01-01'`,
      [names],
    )
    await owner.end()
    await db.close()
    await issuer.close()
  })

  describe('per account', () => {
    it('allows 120 requests a minute, refuses the 121st, and resets with the minute', async () => {
      clock.set('2102-01-01T10:00:15Z')
      const call = caller(app())

      expect(new Set(await times(120, () => call('/v1/saves')))).toEqual(new Set([200]))
      await expectRefusal(await call('/v1/saves'), 'requests', 'account', 45)

      clock.set('2102-01-01T10:01:00Z')
      expect((await call('/v1/saves')).status).toBe(200)
    })

    it('counts a refused or unknown request too', async () => {
      clock.set('2102-01-01T11:00:00Z')
      const call = caller(app({ requests: withMax(DEFAULT_LIMITS.requests, 3) }))

      expect(await times(3, () => call('/v1/nowhere'))).toEqual([404, 404, 404])
      await expectRefusal(await call('/v1/saves'), 'requests', 'account', 60)
    })

    it('allows 60 batches a minute and refuses the 61st, attempts counted', async () => {
      clock.set('2102-01-01T12:00:50Z')
      const call = caller(app())
      const batch = () =>
        call(`/v1/saves/${randomUUID()}/batches`, { method: 'POST', body: { batch_id: 'x' } })

      // Every one of these is refused (malformed), and each still counts.
      expect(new Set(await times(60, batch))).toEqual(new Set([422]))
      await expectRefusal(await batch(), 'batches', 'account', 10)
      // The general limit is not spent yet, so other routes still answer.
      expect((await call('/v1/saves')).status).toBe(200)
    })

    it('allows 10 createSave calls a day and refuses the 11th until the UTC day rolls', async () => {
      clock.set('2102-01-02T18:00:00Z')
      const call = caller(app())
      const create = () => call('/v1/saves', { method: 'POST', body: { batch_id: 'not-a-uuid' } })

      expect(new Set(await times(10, create))).toEqual(new Set([422]))
      clock.set('2102-01-02T23:59:30Z')
      await expectRefusal(
        await call('/v1/saves', { method: 'POST', body: createBody() }),
        'create_save',
        'account',
        30,
      )

      clock.set('2102-01-03T00:00:00Z')
      expect((await call('/v1/saves', { method: 'POST', body: createBody() })).status).toBe(201)
    })

    it('allows 30 capacity checks an hour and refuses the 31st', async () => {
      clock.set('2102-01-04T09:40:00Z')
      const call = caller(app())
      const check = () => call('/v1/capacity-check', { method: 'POST', body: { bytes: 1 } })

      expect(new Set(await times(30, check))).toEqual(new Set([204]))
      await expectRefusal(await check(), 'capacity_check', 'account', 20 * 60)
      clock.set('2102-01-04T10:00:00Z')
      expect((await check()).status).toBe(204)
    })

    // No Kinde config, so each admitted change answers 503: the count is
    // taken at admission, before the handler runs.
    it('allows 3 password changes an hour and refuses the 4th', async () => {
      clock.set('2102-01-06T09:40:00Z')
      const call = caller(app())
      const change = () => call('/v1/account/password-change', { method: 'POST' })

      expect(new Set(await times(3, change))).toEqual(new Set([503]))
      await expectRefusal(await change(), 'password_change', 'account', 20 * 60)
      clock.set('2102-01-06T10:00:00Z')
      expect((await change()).status).toBe(503)
    })

    it('allows 5 password changes a day and refuses the 6th', async () => {
      clock.set('2102-01-07T09:00:00Z')
      const call = caller(app())
      const change = () => call('/v1/account/password-change', { method: 'POST' })

      expect(new Set(await times(3, change))).toEqual(new Set([503]))
      clock.set('2102-01-07T10:00:00Z')
      expect(new Set(await times(2, change))).toEqual(new Set([503]))
      clock.set('2102-01-07T23:00:00Z')
      await expectRefusal(await change(), 'password_change', 'account', 60 * 60)
      clock.set('2102-01-08T00:00:00Z')
      expect((await change()).status).toBe(503)
    })

    it('refuses an over-limit 12 MiB request before reading its body', async () => {
      clock.set('2102-01-05T12:00:00Z')
      const target = app({ createSave: withMax(DEFAULT_LIMITS.createSave, 0) })
      const subject = `kp_${randomUUID()}`
      subjects.push(subject)

      let pulled = 0
      const chunk = new Uint8Array(MiB)
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1
          if (pulled > 12) controller.close()
          else controller.enqueue(chunk)
        },
      })
      const res = await target.request(
        new Request('http://localhost/v1/saves', {
          method: 'POST',
          headers: {
            ...apiHeaders(await issuer.sign({ sub: subject })),
            Origin: ORIGIN,
            'Content-Type': 'application/json',
            'Content-Length': String(12 * MiB),
          },
          body,
          duplex: 'half',
        } as RequestInit),
      )

      // A ReadableStream pulls once to fill its queue on creation; nothing more
      // was asked of it.
      expect(pulled).toBeLessThanOrEqual(1)
      await expectRefusal(res, 'create_save', 'account', 12 * 3600)
    })
  })

  describe('new accounts', () => {
    const count = async (name: string, key: string) =>
      (
        await owner.query<{ count: number }>(
          'select count::int from rate_counters where limit_name = $1 and scope_key = $2',
          [name, key],
        )
      ).rows[0]?.count

    it('refuses the fourth new account from one IP in a day with 429, creating no row', async () => {
      clock.set('2102-02-01T06:00:00Z')
      const perIp = own(DEFAULT_LIMITS.newAccountsPerIp, 3)
      const target = app({
        newAccountsPerIp: perIp,
        newAccounts: { ...TEST_LIMITS.newAccounts, name: perIp.name },
      })
      const ip = { 'CF-Connecting-IP': '198.51.100.17' }

      for (let i = 0; i < 3; i++) {
        expect((await caller(target)('/v1/saves', { headers: ip })).status).toBe(200)
      }
      const fourth = `kp_${randomUUID()}`
      await expectRefusal(
        await caller(target, fourth)('/v1/saves', { headers: ip }),
        'new_account',
        'ip',
        18 * 3600,
      )
      const { rowCount } = await owner.query('select 1 from users where subject = $1', [fourth])
      expect(rowCount).toBe(0)
      expect(await count(perIp.name, 'ip:198.51.100.17')).toBe(4)
    })

    it('refuses past the global figure, logging near and then refusing with page', async () => {
      clock.set('2102-02-02T06:00:00Z')
      const global = own(DEFAULT_LIMITS.newAccounts, 5)
      const { log, lines } = captureLog(clock.now)
      const target = app(
        {
          newAccounts: global,
          newAccountsPerIp: { ...TEST_LIMITS.newAccountsPerIp, name: global.name },
        },
        log,
      )

      for (let i = 0; i < 5; i++) {
        const ip = { 'CF-Connecting-IP': `192.0.2.${i}` }
        expect((await caller(target)('/v1/saves', { headers: ip })).status).toBe(200)
      }
      await expectRefusal(
        await caller(target)('/v1/saves', { headers: { 'CF-Connecting-IP': '192.0.2.9' } }),
        'new_account',
        'global',
        18 * 3600,
      )
      const signals = lines.filter((l) => l.kind === 'rate_limit')
      expect(signals).toEqual([
        expect.objectContaining({
          severity: 'WARNING',
          limit: 'new_account',
          total: 5,
          max: 5,
          page: 'global_limit_near',
        }),
        expect.objectContaining({
          severity: 'ERROR',
          limit: 'new_account',
          total: 6,
          page: 'global_limit_refusing',
        }),
      ])
    })
  })

  describe('byte budgets', () => {
    const upload = async (call: ReturnType<typeof caller>) => {
      const document = newSave()
      const res = await call('/v1/saves', {
        method: 'POST',
        body: { batch_id: randomUUID(), document },
      })
      expect(res.status).toBe(201)
      return document.save.id
    }

    it('lets the read that crosses the account budget through and refuses the next', async () => {
      clock.set('2102-03-01T08:00:00Z')
      const readBytes = own(DEFAULT_LIMITS.readBytes, 100)
      const call = caller(
        app({
          readBytes,
          globalReadBytes: { ...TEST_LIMITS.globalReadBytes, name: readBytes.name },
        }),
      )
      const saveId = await upload(call)

      const first = await call(`/v1/saves/${saveId}`)
      expect(first.status).toBe(200)
      expect(first.headers.get('content-type')).toMatch(/^application\/json/)
      const etag = first.headers.get('etag')!
      expect((await first.text()).length).toBeGreaterThan(100)

      await expectRefusal(await call(`/v1/saves/${saveId}`), 'read_bytes', 'account', 16 * 3600)
      // HEAD and a matching If-None-Match move no save bytes, so they still answer.
      expect((await call(`/v1/saves/${saveId}`, { method: 'HEAD' })).status).toBe(200)
      expect(
        (await call(`/v1/saves/${saveId}`, { headers: { 'If-None-Match': etag } })).status,
      ).toBe(304)

      clock.set('2102-03-02T00:00:00Z')
      expect((await call(`/v1/saves/${saveId}`)).status).toBe(200)
    })

    it('counts a snapshot read against the same budget as a load', async () => {
      clock.set('2102-03-01T09:00:00Z')
      const readBytes = own(DEFAULT_LIMITS.readBytes, 1)
      const call = caller(
        app({
          readBytes,
          globalReadBytes: { ...TEST_LIMITS.globalReadBytes, name: readBytes.name },
        }),
      )
      const saveId = await upload(call)

      // "null" is 4 bytes, so the first read crosses the budget.
      const first = await call(`/v1/saves/${saveId}/snapshot`)
      expect(first.status).toBe(200)
      expect(await first.text()).toBe('null')

      await expectRefusal(
        await call(`/v1/saves/${saveId}/snapshot`),
        'read_bytes',
        'account',
        15 * 3600,
      )
      await expectRefusal(await call(`/v1/saves/${saveId}`), 'read_bytes', 'account', 15 * 3600)
    })

    it('refuses every account once the global day is spent, and signals it', async () => {
      clock.set('2102-03-03T08:00:00Z')
      const name = `spec_read_bytes_${randomUUID()}`
      names.push(name)
      const { log, lines } = captureLog(clock.now)
      const target = app(
        {
          readBytes: { ...DEFAULT_LIMITS.readBytes, name },
          globalReadBytes: { ...DEFAULT_LIMITS.globalReadBytes, name, max: 100 },
        },
        log,
      )
      const first = caller(target)
      const second = caller(target)
      const firstSave = await upload(first)
      const secondSave = await upload(second)

      expect((await first(`/v1/saves/${firstSave}`)).status).toBe(200)
      await expectRefusal(
        await second(`/v1/saves/${secondSave}`),
        'read_bytes',
        'global',
        16 * 3600,
      )
      expect(lines.filter((l) => l.kind === 'rate_limit')).toEqual([
        expect.objectContaining({
          severity: 'ERROR',
          limit: 'read_bytes',
          max: 100,
          page: 'global_limit_refusing',
        }),
      ])
    })

    it('refuses a new batch once the account’s live batch store is over budget', async () => {
      clock.set('2102-03-04T08:00:00Z')
      // Enough for one stored createSave response's claim, not for a second.
      const call = caller(app({ batchStoreBytes: 64 }))
      const document = newSave()
      const body = { batch_id: randomUUID(), document }
      expect((await call('/v1/saves', { method: 'POST', body })).status).toBe(201)

      const batch = await call(`/v1/saves/${document.save.id}/batches`, {
        method: 'POST',
        body: { batch_id: randomUUID(), writes: [] },
      })
      await expectRefusal(batch, 'batch_store', 'account', 24 * 3600)
      // A replay stores nothing, so it is not measured: it still answers.
      expect((await call('/v1/saves', { method: 'POST', body })).status).toBe(201)

      // Retry-After counts down to the oldest key's expiry, on the same clock.
      clock.set('2102-03-05T07:59:00Z')
      const later = { batch_id: randomUUID(), writes: [] }
      const path = `/v1/saves/${document.save.id}/batches`
      await expectRefusal(
        await call(path, { method: 'POST', body: later }),
        'batch_store',
        'account',
        60,
      )
      // Once it expires, the purge empties the store and the batch is judged on its merits.
      clock.set('2102-03-05T08:00:00Z')
      expect((await call(path, { method: 'POST', body: later })).status).not.toBe(429)
    })
  })
})

describe('rate limits on the wake group', () => {
  const clock = movableClock('2102-04-01T10:00:40Z')
  const fakeDb = {
    withAnonymous: async () => ({ rows: [] }),
  } as unknown as Db
  const wake = (target: ReturnType<typeof appWithIssuer>, ip: string) =>
    target.request('/v1/wake', {
      headers: { ...apiHeaders(), Origin: ORIGIN, 'CF-Connecting-IP': ip },
    })

  it('allows 6 wakes a minute per IP, refuses the 7th, and resets with the minute', async () => {
    const issuer = { issuer: 'x', audience: 'x', jwksUrl: 'http://127.0.0.1:1' } as TestIssuer
    const target = appWithIssuer(fakeDb, issuer, { now: clock.now })

    const statuses = []
    for (let i = 0; i < 6; i++) statuses.push((await wake(target, '203.0.113.5')).status)
    expect(statuses).toEqual([204, 204, 204, 204, 204, 204])

    const refused = await wake(target, '203.0.113.5')
    expect(refused.status).toBe(429)
    expect(refused.headers.get('retry-after')).toBe('20')
    expect(refused.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(await refused.json()).toEqual({
      error: { kind: 'rate_limited', reason: 'wake', scope: 'ip', message: expect.any(String) },
    })
    expect((await wake(target, '203.0.113.6')).status).toBe(204)

    clock.set('2102-04-01T10:01:00Z')
    expect((await wake(target, '203.0.113.5')).status).toBe(204)
  })
})
