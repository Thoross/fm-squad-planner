import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { addReadBytes, GLOBAL_KEY, hitLimits, ipKey, refusalAmong } from '@/db/rate-counters.ts'
import { DEFAULT_LIMITS, type Limit } from '@/limits.ts'
import { testAdmission, withMax } from '../fixtures/limits.ts'

// The Postgres counters (ADR 0023 §9, migration 0009), as the app role calls
// them. Each spec counts under scope keys of its own, so specs never share a
// counter; the owner connection inspects and cleans up rows app cannot read.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL

const perMinute: Limit = { ...DEFAULT_LIMITS.requests, name: 'spec_per_minute', max: 2 }
const perHour: Limit = { ...DEFAULT_LIMITS.capacityCheck, name: 'spec_per_hour', max: 2 }
const perDay: Limit = { ...DEFAULT_LIMITS.createSave, name: 'spec_per_day', max: 2 }

describe('refusalAmong', () => {
  it('refuses only a total over the figure', () => {
    const hits = [{ limit: perMinute, key: 'k', amount: 1 }]
    expect(refusalAmong(hits, [2], [30])).toBeUndefined()
    expect(refusalAmong(hits, [3], [30])).toEqual({
      reason: 'requests',
      scope: 'account',
      retryAfter: 30,
    })
  })

  it('names the refused limit whose window rolls last', () => {
    const hits = [
      { limit: perMinute, key: 'k', amount: 1 },
      { limit: perDay, key: 'k', amount: 1 },
      { limit: perHour, key: 'k', amount: 1 },
    ]
    expect(refusalAmong(hits, [3, 3, 1], [30, 5000, 900])).toMatchObject({
      reason: 'create_save',
      retryAfter: 5000,
    })
    expect(refusalAmong(hits, [3, 3, 3], [30, 5000, 900])).toMatchObject({
      reason: 'create_save',
      retryAfter: 5000,
    })
  })
})

describe('ipKey', () => {
  it('keys an address, and pools requests with none', () => {
    expect(ipKey('203.0.113.7')).toBe('ip:203.0.113.7')
    expect(ipKey(undefined)).toBe('ip:unknown')
    expect(ipKey('')).toBe('ip:unknown')
  })
})

describe.skipIf(!appUrl || !ownerUrl)('hit_limits and add_read_bytes as the app role', () => {
  let db: Db
  let owner: pg.Client
  const keys: string[] = []
  const subjects: string[] = []

  const key = () => {
    const k = `spec:${randomUUID()}`
    keys.push(k)
    return k
  }
  const hit = (hits: { limit: Limit; key: string; amount: number }[], at: string) =>
    db.withAnonymous((tx) => hitLimits(tx, hits, new Date(at)))
  const rowsFor = async (k: string) =>
    (
      await owner.query(
        `select limit_name, window_start, count::int as count from rate_counters
          where scope_key = $1 order by limit_name, window_start`,
        [k],
      )
    ).rows

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  afterAll(async () => {
    await owner.query('delete from rate_counters where scope_key = any($1)', [keys])
    await owner.query('delete from users where subject = any($1)', [subjects])
    await owner.end()
    await db.close()
  })

  it('counts each attempt in its window and refuses past the figure', async () => {
    const k = key()
    const at = '2101-03-04T05:06:30Z'
    const counts = []
    for (let i = 0; i < 3; i++)
      counts.push(await hit([{ limit: perMinute, key: k, amount: 1 }], at))
    expect(counts.map((c) => c.totals[0])).toEqual([1, 2, 3])
    expect(counts.map((c) => c.refusal)).toEqual([
      undefined,
      undefined,
      { reason: 'requests', scope: 'account', retryAfter: 30 },
    ])
  })

  it.each([
    [perMinute, '2101-03-04T05:06:59.999Z', '2101-03-04T05:07:00Z', '2101-03-04T05:06:00Z', 1],
    [perHour, '2101-03-04T05:59:00Z', '2101-03-04T06:00:00Z', '2101-03-04T05:00:00Z', 60],
    [perDay, '2101-03-04T23:59:00Z', '2101-03-05T00:00:00Z', '2101-03-04T00:00:00Z', 60],
  ] as const)(
    'aligns the %o window and starts a new one when it rolls',
    async (limit, last, next, start, retryAfter) => {
      const k = key()
      await hit([{ limit, key: k, amount: 1 }], start)
      const before = await hit([{ limit, key: k, amount: 1 }], last)
      expect(before.totals).toEqual([2])
      // Retry-After is whole seconds, never 0.
      expect(before.refusal).toBeUndefined()
      const over = await hit([{ limit, key: k, amount: 1 }], last)
      expect(over.refusal?.retryAfter).toBe(retryAfter)

      const after = await hit([{ limit, key: k, amount: 1 }], next)
      expect(after).toEqual({ refusal: undefined, totals: [1] })
      expect((await rowsFor(k)).map((r) => [r.window_start.toISOString(), r.count])).toEqual([
        [new Date(start).toISOString(), 3],
        [new Date(next).toISOString(), 1],
      ])
    },
  )

  it('aligns the day to UTC whatever the session time zone', async () => {
    const k = key()
    await db.withAnonymous(async (tx) => {
      await tx.query(`set local timezone = 'Pacific/Auckland'`)
      await hitLimits(tx, [{ limit: perDay, key: k, amount: 1 }], new Date('2101-03-04T20:00:00Z'))
    })
    const [row] = await rowsFor(k)
    expect(row.window_start.toISOString()).toBe('2101-03-04T00:00:00.000Z')
  })

  it('hits several counters in one call, keeping them apart by name', async () => {
    const k = key()
    const at = '2101-03-04T00:00:00Z'
    const counted = await hit(
      [
        { limit: perHour, key: k, amount: 1 },
        { limit: perDay, key: k, amount: 5 },
      ],
      at,
    )
    // Both windows start at midnight; their names keep them in separate rows.
    expect(counted.totals).toEqual([1, 5])
    expect(counted.refusal).toMatchObject({ reason: 'create_save', retryAfter: 86_400 })
    expect(await rowsFor(k)).toHaveLength(2)
  })

  it('reads a counter without writing one when the amount is 0', async () => {
    const k = key()
    const at = '2101-03-04T00:00:00Z'
    expect((await hit([{ limit: perDay, key: k, amount: 0 }], at)).totals).toEqual([0])
    expect(await rowsFor(k)).toEqual([])
    await hit([{ limit: perDay, key: k, amount: 3 }], at)
    expect(await hit([{ limit: perDay, key: k, amount: 0 }], at)).toMatchObject({
      totals: [3],
      refusal: { reason: 'create_save' },
    })
  })

  it('answers nothing for no hits, without a query', async () => {
    const counted = await hitLimits(
      {
        query: () => {
          throw new Error('queried')
        },
      },
      [],
      new Date(),
    )
    expect(counted).toEqual({ refusal: undefined, totals: [] })
  })

  it('purges windows that started over a day ago by the database clock', async () => {
    const stale = key()
    const current = key()
    await owner.query(
      `insert into rate_counters values
         ($1, 'spec_per_day', now() - interval '25 hours', 7),
         ($2, 'spec_per_day', now() - interval '23 hours', 7)`,
      [stale, current],
    )
    await hit([{ limit: perMinute, key: key(), amount: 1 }], new Date().toISOString())
    expect(await rowsFor(stale)).toEqual([])
    expect(await rowsFor(current)).toHaveLength(1)
  })

  it.each([
    [
      'mismatched arrays',
      'select hit_limits(array[$1], array[]::text[], array[]::text[], array[]::bigint[], now())',
    ],
    ['no time', "select hit_limits(array[$1], array['n'], array['day'], array[1::bigint], null)"],
    [
      'an unknown window',
      "select hit_limits(array[$1], array['n'], array['week'], array[1::bigint], now())",
    ],
    [
      'a negative amount',
      "select hit_limits(array[$1], array['n'], array['day'], array[-1::bigint], now())",
    ],
  ])('refuses %s', async (_case, sql) => {
    await expect(db.withAnonymous((tx) => tx.query(sql, [key()]))).rejects.toThrow(/hit_limits/)
  })

  it('charges the caller and the global day with read bytes, and nothing with no user', async () => {
    const subject = `kp_${randomUUID()}`
    subjects.push(subject)
    const resolution = await db.resolveUser(subject, testAdmission())
    if (resolution.kind !== 'user') throw new Error('no account')
    const userId = resolution.userId
    keys.push(userId)
    const limit: Limit = { ...DEFAULT_LIMITS.readBytes, name: `spec_read_${randomUUID()}` }
    const at = new Date('2101-03-04T12:00:00Z')

    expect(await db.withAnonymous((tx) => addReadBytes(tx, limit, 100, at))).toBe(0)
    await db.withUser(userId, (tx) => addReadBytes(tx, limit, 100, at))
    const global = await db.withUser(userId, (tx) => addReadBytes(tx, limit, 50, at))

    expect(global).toBe(150)
    expect(await rowsFor(userId)).toEqual([
      { limit_name: limit.name, window_start: new Date('2101-03-04T00:00:00Z'), count: 150 },
    ])
    const { rows } = await owner.query(
      'delete from rate_counters where scope_key = $1 and limit_name = $2 returning count::int',
      [GLOBAL_KEY, limit.name],
    )
    expect(rows).toEqual([{ count: 150 }])
  })
})

describe.skipIf(!appUrl || !ownerUrl)('resolve_user’s new-account limits', () => {
  let db: Db
  let owner: pg.Client
  const subjects: string[] = []
  const names: string[] = []

  const subject = () => {
    const s = `kp_${randomUUID()}`
    subjects.push(s)
    return s
  }
  // A counter name of the spec's own, so its global row is the spec's alone.
  const limits = (perIp: number, global: number) => {
    const name = `spec_new_accounts_${randomUUID()}`
    names.push(name)
    return {
      newAccountsPerIp: { ...withMax(DEFAULT_LIMITS.newAccountsPerIp, perIp), name },
      newAccounts: { ...withMax(DEFAULT_LIMITS.newAccounts, global), name },
    }
  }
  const usersFor = async (s: string) =>
    (await owner.query('select id from users where subject = $1', [s])).rowCount

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  afterAll(async () => {
    await owner.query('delete from rate_counters where limit_name = any($1)', [names])
    await owner.query('delete from users where subject = any($1)', [subjects])
    await owner.end()
    await db.close()
  })

  const at = new Date('2101-06-07T12:00:00Z')

  it('refuses the fourth new account from one IP in a day, and creates no row', async () => {
    const figures = limits(3, 100)
    const ip = `198.51.100.${Math.floor(Math.random() * 250)}`
    const admission = testAdmission({ at, ip, ...figures })
    for (let i = 0; i < 3; i++) {
      expect((await db.resolveUser(subject(), admission)).kind).toBe('user')
    }
    const fourth = subject()
    expect(await db.resolveUser(fourth, admission)).toEqual({
      kind: 'refused',
      refusal: { reason: 'new_account', scope: 'ip', retryAfter: 12 * 3600 },
    })
    expect(await usersFor(fourth)).toBe(0)
    // Another address is still welcome the same day.
    const elsewhere = await db.resolveUser(subject(), { ...admission, ip: '192.0.2.1' })
    expect(elsewhere).toMatchObject({ kind: 'user', newAccounts: 4 })
  })

  it('refuses past the global figure, and creates no row', async () => {
    const figures = limits(100, 2)
    const ipFor = (i: number) => `203.0.113.${i}`
    expect(
      await db.resolveUser(subject(), testAdmission({ at, ip: ipFor(1), ...figures })),
    ).toMatchObject({
      kind: 'user',
      newAccounts: 1,
    })
    await db.resolveUser(subject(), testAdmission({ at, ip: ipFor(2), ...figures }))
    const third = subject()
    expect(await db.resolveUser(third, testAdmission({ at, ip: ipFor(3), ...figures }))).toEqual({
      kind: 'refused',
      refusal: { reason: 'new_account', scope: 'global', retryAfter: 12 * 3600 },
      newAccounts: 3,
    })
    expect(await usersFor(third)).toBe(0)
  })

  it('does not spend the global day on an IP that is already refused', async () => {
    const figures = limits(1, 100)
    const admission = testAdmission({ at, ip: '198.51.100.250', ...figures })
    await db.resolveUser(subject(), admission)
    await db.resolveUser(subject(), admission)
    await db.resolveUser(subject(), admission)
    const { rows } = await owner.query(
      `select count::int from rate_counters where scope_key = 'global' and limit_name = $1`,
      [figures.newAccounts.name],
    )
    expect(rows).toEqual([{ count: 1 }])
  })

  it('never counts a returning user, even once the limits are spent', async () => {
    const figures = limits(1, 1)
    const s = subject()
    const admission = testAdmission({ at, ip: '192.0.2.200', ...figures })
    const first = await db.resolveUser(s, admission)
    expect(first).toMatchObject({ kind: 'user', newAccounts: 1 })
    const again = await db.resolveUser(s, admission)
    expect(again).toEqual({
      kind: 'user',
      userId: (first as { userId: string }).userId,
      refusal: undefined,
    })
  })

  it('hits the account’s count limits in the same call', async () => {
    const figures = limits(100, 100)
    const s = subject()
    const name = `spec_requests_${randomUUID()}`
    names.push(name)
    const requests: Limit = { ...DEFAULT_LIMITS.requests, name, max: 1 }
    const admission = testAdmission({ at, ...figures, accountLimits: [requests] })
    expect((await db.resolveUser(s, admission)).kind).toBe('user')
    expect(await db.resolveUser(s, admission)).toMatchObject({
      kind: 'user',
      refusal: { reason: 'requests', scope: 'account', retryAfter: 60 },
    })
  })

  it('still answers an outbox subject as unknown, creating no row', async () => {
    const s = subject()
    await owner.query(
      'insert into pending_identity_deletions (subject, requested_at) values ($1, now())',
      [s],
    )
    try {
      expect(await db.resolveUser(s, testAdmission({ at, ...limits(100, 100) }))).toEqual({
        kind: 'unknown',
      })
      expect(await usersFor(s)).toBe(0)
    } finally {
      await owner.query('delete from pending_identity_deletions where subject = $1', [s])
    }
  })
})
