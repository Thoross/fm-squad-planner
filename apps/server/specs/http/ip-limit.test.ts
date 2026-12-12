import { describe, expect, it } from 'vite-plus/test'
import { createIpCounter } from '@/http/ip-limit.ts'
import { DEFAULT_LIMITS } from '@/limits.ts'
import { movableClock } from '../fixtures/clock.ts'
import { withMax } from '../fixtures/limits.ts'

// The per-instance, per-IP fixed window (ADR 0023 §6).
describe('createIpCounter', () => {
  it('refuses past the figure with the seconds left in the window', () => {
    const clock = movableClock('2102-05-01T10:00:00.500Z')
    const counter = createIpCounter(withMax(DEFAULT_LIMITS.wake, 2), clock.now)
    expect(counter.hit('a')).toBeUndefined()
    expect(counter.hit('a')).toBeUndefined()
    expect(counter.hit('a')).toEqual({ reason: 'wake', scope: 'ip', retryAfter: 60 })
    clock.set('2102-05-01T10:00:59.900Z')
    // Never 0: a client told to wait 0 seconds would retry at once.
    expect(counter.hit('a')?.retryAfter).toBe(1)
  })

  it('answers a spent IP without counting', () => {
    const clock = movableClock('2102-05-01T10:00:00Z')
    const counter = createIpCounter(withMax(DEFAULT_LIMITS.identityEvents, 1), clock.now)
    expect(counter.spent('a')).toBeUndefined()
    expect(counter.spent('a')).toBeUndefined()
    counter.hit('a')
    expect(counter.spent('a')).toEqual({ reason: 'identity_events', scope: 'ip', retryAfter: 60 })
    expect(counter.spent('b')).toBeUndefined()
    clock.set('2102-05-01T10:01:00Z')
    expect(counter.spent('a')).toBeUndefined()
  })

  it('keeps each IP apart, and pools requests with none', () => {
    const clock = movableClock('2102-05-01T10:00:00Z')
    const counter = createIpCounter(withMax(DEFAULT_LIMITS.wake, 1), clock.now)
    expect(counter.hit('a')).toBeUndefined()
    expect(counter.hit('b')).toBeUndefined()
    expect(counter.hit(undefined)).toBeUndefined()
    expect(counter.hit('')).toBeDefined()
  })

  it('drops every IP when the window rolls, so memory holds one window', () => {
    const clock = movableClock('2102-05-01T10:00:00Z')
    const counter = createIpCounter(withMax(DEFAULT_LIMITS.wake, 1), clock.now)
    for (let i = 0; i < 50; i++) counter.hit(`10.0.0.${i}`)
    expect(counter.size).toBe(50)
    clock.set('2102-05-01T10:01:00Z')
    expect(counter.hit('10.0.0.1')).toBeUndefined()
    expect(counter.size).toBe(1)
  })

  it.each([
    ['hour', '2102-05-01T10:59:00Z', 60],
    ['day', '2102-05-01T23:30:00Z', 1800],
  ] as const)('aligns an %s window to UTC', (window, at, retryAfter) => {
    const counter = createIpCounter(
      { ...DEFAULT_LIMITS.wake, window, max: 0 },
      movableClock(at).now,
    )
    expect(counter.hit('a')?.retryAfter).toBe(retryAfter)
  })
})
