import { describe, expect, it } from 'vite-plus/test'
import pg from 'pg'
import { createPager } from '@/logger/pager.ts'
import { createNeonQuotaReporter, neonQuotaCause } from '@/db/neon-quota.ts'
import { captureLog } from '../fixtures/captureLog.ts'
import { movableClock } from '../fixtures/clock.ts'
import { computeQuotaError, transferQuotaError, unnamedQuotaError } from '../fixtures/neonQuota.ts'

const withCode = (code: string, message: string) => {
  const error = new pg.DatabaseError(message, message.length, 'error')
  error.code = code
  return error
}

describe('neonQuotaCause', () => {
  it('reads a 53000 naming the compute time quota as compute', () => {
    expect(neonQuotaCause(computeQuotaError())).toBe('compute')
  })

  it('reads a 53000 naming the data transfer quota as transfer', () => {
    expect(neonQuotaCause(transferQuotaError())).toBe('transfer')
  })

  it('reads a 53000 that names no quota as compute', () => {
    expect(neonQuotaCause(unnamedQuotaError())).toBe('compute')
  })

  it('recognises a message that names a quota, even without the code', () => {
    expect(neonQuotaCause(new Error('Your project has exceeded the active time quota.'))).toBe(
      'compute',
    )
    expect(neonQuotaCause(new Error('COMPUTE_TIME_QUOTA_EXCEEDED'))).toBe('compute')
    expect(neonQuotaCause(new Error('ACTIVE_TIME_QUOTA_EXCEEDED'))).toBe('compute')
    expect(neonQuotaCause(new Error('DATA_TRANSFER_QUOTA_EXCEEDED'))).toBe('transfer')
    expect(neonQuotaCause(new Error('Your project has exceeded the data transfer quota.'))).toBe(
      'transfer',
    )
  })

  it('finds the quota error behind a wrapping error', () => {
    const wrapped = new Error('query failed', { cause: transferQuotaError() })
    expect(neonQuotaCause(wrapped)).toBe('transfer')
  })

  it('ignores every other failure, including the other 53xxx codes', () => {
    expect(neonQuotaCause(new Error('connection refused'))).toBeUndefined()
    expect(neonQuotaCause(withCode('53300', 'sorry, too many clients already'))).toBeUndefined()
    expect(neonQuotaCause(withCode('53100', 'could not extend file'))).toBeUndefined()
    expect(
      neonQuotaCause(new Error('Your project has exceeded the logical size quota')),
    ).toBeUndefined()
    expect(neonQuotaCause('53000')).toBeUndefined()
    expect(neonQuotaCause(undefined)).toBeUndefined()
  })
})

describe('createNeonQuotaReporter', () => {
  function setup(start: string) {
    const time = movableClock(start)
    const { log, lines } = captureLog(time.now)
    const report = createNeonQuotaReporter(createPager(log, time.now), time.now)
    return { report, lines, at: time.set }
  }

  it('answers false and logs nothing for any other error', () => {
    const { report, lines } = setup('2026-11-15T12:00:00Z')

    expect(report(new Error('connection refused'))).toBe(false)
    expect(lines).toEqual([])
  })

  it('logs neon_quota_exhausted with its cause, paged on the first line', () => {
    const { report, lines } = setup('2026-11-15T12:00:00Z')

    expect(report(computeQuotaError())).toBe(true)

    expect(lines).toEqual([
      {
        time: '2026-11-15T12:00:00.000Z',
        severity: 'ERROR',
        message: 'neon_quota_exhausted',
        kind: 'database',
        cause: 'compute',
        page: 'neon_quota_exhausted',
      },
    ])
  })

  it('logs at most once per 10 minutes, and still recognises every error', () => {
    const { report, lines, at } = setup('2026-11-15T12:00:00Z')

    expect(report(computeQuotaError())).toBe(true)
    at('2026-11-15T12:09:59.999Z')
    expect(report(transferQuotaError())).toBe(true)
    expect(lines).toHaveLength(1)

    at('2026-11-15T12:10:00Z')
    expect(report(transferQuotaError())).toBe(true)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatchObject({ message: 'neon_quota_exhausted', cause: 'transfer' })
  })

  it('pages only the first line of the UTC day', () => {
    const { report, lines, at } = setup('2026-11-15T23:40:00Z')

    report(computeQuotaError())
    at('2026-11-15T23:50:00Z')
    report(computeQuotaError())
    at('2026-11-16T00:00:00Z')
    report(computeQuotaError())
    at('2026-11-16T00:10:00Z')
    report(computeQuotaError())

    expect(lines.map((line) => line.page)).toEqual([
      'neon_quota_exhausted',
      undefined,
      'neon_quota_exhausted',
      undefined,
    ])
  })
})
