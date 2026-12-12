import { describe, expect, it } from 'vite-plus/test'
import { createPager } from '@/logger/pager.ts'
import { captureLog } from '../fixtures/captureLog.ts'
import { movableClock } from '../fixtures/clock.ts'

function setup(start: string) {
  const time = movableClock(start)
  const { log, lines } = captureLog(time.now)
  const pager = createPager(log, time.now)
  return { time, lines, pager }
}

describe('createPager', () => {
  it('adds page to the first line of a signal, with the line logged at its severity', () => {
    const { lines, pager } = setup('2026-11-15T09:00:00Z')

    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted', { cause: 'compute' })

    expect(lines).toEqual([
      {
        time: '2026-11-15T09:00:00.000Z',
        severity: 'ERROR',
        message: 'neon_quota_exhausted',
        cause: 'compute',
        page: 'neon_quota_exhausted',
      },
    ])
  })

  it('logs later lines of the same signal that UTC day without page', () => {
    const { time, lines, pager } = setup('2026-11-15T00:00:00Z')

    pager.log('warning', 'global_limit_near', 'global limit near')
    time.set('2026-11-15T23:59:59.999Z')
    pager.log('warning', 'global_limit_near', 'global limit near')

    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ severity: 'WARNING', page: 'global_limit_near' })
    expect(lines[1]).not.toHaveProperty('page')
  })

  it('pages again on the first line of the next UTC day', () => {
    const { time, lines, pager } = setup('2026-11-15T23:59:00Z')

    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')
    time.set('2026-11-16T00:00:00Z')
    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')
    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')

    expect(lines.map((line) => line.page)).toEqual([
      'neon_quota_exhausted',
      'neon_quota_exhausted',
      undefined,
    ])
  })

  it('keeps a separate daily allowance per signal', () => {
    const { lines, pager } = setup('2026-11-15T12:00:00Z')

    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')
    pager.log('warning', 'global_limit_near', 'global limit near')
    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')

    expect(lines.map((line) => line.page)).toEqual([
      'neon_quota_exhausted',
      'global_limit_near',
      undefined,
    ])
  })

  it('gives each pager its own allowance, as each instance has its own', () => {
    const { time, lines, pager } = setup('2026-11-15T12:00:00Z')
    const otherLog = captureLog(time.now)
    const other = createPager(otherLog.log, time.now)

    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')
    other.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')
    pager.log('error', 'neon_quota_exhausted', 'neon_quota_exhausted')

    // The second pager's page does not use up this one's, nor the reverse.
    expect(lines.map((line) => line.page)).toEqual(['neon_quota_exhausted', undefined])
    expect(otherLog.lines.map((line) => line.page)).toEqual(['neon_quota_exhausted'])
  })

  it('does not let a caller set page directly', () => {
    const { lines, pager } = setup('2026-11-15T12:00:00Z')

    pager.log('error', 'neon_quota_exhausted', 'first')
    pager.log('error', 'neon_quota_exhausted', 'second', { page: 'forged' } as never)

    expect(lines[1]).not.toHaveProperty('page')
  })
})
