import { describe, expect, it } from 'vite-plus/test'
import { DEFAULT_LIMITS } from '@/limits.ts'
import {
  createGlobalLimitSignal,
  GLOBAL_LIMIT_NEAR,
  GLOBAL_LIMIT_REFUSING,
} from '@/logger/global-limits.ts'
import { createPager } from '@/logger/pager.ts'
import { captureLog } from '../fixtures/captureLog.ts'
import { movableClock } from '../fixtures/clock.ts'
import { withMax } from '../fixtures/limits.ts'

// ADR 0023 §2: near past 80%, once a UTC day; refusing at most once an hour.
// The pager adds `page` to the first line of each signal per UTC day.
describe('createGlobalLimitSignal', () => {
  const setup = () => {
    const clock = movableClock('2102-06-01T09:00:00Z')
    const { log, lines } = captureLog(clock.now)
    const signal = createGlobalLimitSignal(createPager(log, clock.now), clock.now)
    return { clock, lines, signal }
  }
  const accounts = withMax(DEFAULT_LIMITS.newAccounts, 10)
  const reads = withMax(DEFAULT_LIMITS.globalReadBytes, 100)

  it('says nothing at or under 80%', () => {
    const { lines, signal } = setup()
    signal(accounts, 0)
    signal(accounts, 8)
    expect(lines).toEqual([])
  })

  it('warns once a day past 80%, with page on the first', () => {
    const { clock, lines, signal } = setup()
    signal(accounts, 9)
    signal(accounts, 10)
    expect(lines).toEqual([
      expect.objectContaining({
        severity: 'WARNING',
        kind: 'rate_limit',
        limit: 'new_account',
        total: 9,
        max: 10,
        page: GLOBAL_LIMIT_NEAR,
      }),
    ])
    clock.set('2102-06-02T00:00:00Z')
    signal(accounts, 9)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatchObject({ page: GLOBAL_LIMIT_NEAR })
  })

  it('errors at most hourly while refusing; only the day’s first pages', () => {
    const { clock, lines, signal } = setup()
    signal(accounts, 11)
    clock.set('2102-06-01T09:59:59Z')
    signal(accounts, 30)
    clock.set('2102-06-01T10:00:00Z')
    signal(accounts, 31)
    expect(lines).toEqual([
      expect.objectContaining({ severity: 'ERROR', total: 11, page: GLOBAL_LIMIT_REFUSING }),
      expect.not.objectContaining({ page: expect.anything() }),
    ])
    expect(lines[1]).toMatchObject({ severity: 'ERROR', total: 31 })
  })

  it('keeps each limit’s rationing apart, sharing the day’s page per signal', () => {
    const { lines, signal } = setup()
    signal(accounts, 9)
    signal(reads, 90)
    expect(lines.map((l) => [l.limit, l.page])).toEqual([
      ['new_account', GLOBAL_LIMIT_NEAR],
      ['read_bytes', undefined],
    ])
  })
})
