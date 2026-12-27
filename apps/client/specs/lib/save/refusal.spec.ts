import { StorageError } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vite-plus/test'
import { refusalOf } from '#lib/save/refusal.ts'

const limited = (detail: ConstructorParameters<typeof StorageError>[2]) =>
  refusalOf(new StorageError('rate_limited', 'too many', detail))

describe('refusalOf', () => {
  it('words a full account by which limit it met', () => {
    expect(refusalOf(new StorageError('full', '', { reason: 'save_count' }))?.title).toBe(
      'Your account already holds three saves',
    )
    expect(refusalOf(new StorageError('full', '', { reason: 'bytes' }))?.text).toContain('10 MiB')
  })

  it.each([
    [{ reason: 'create_save', retryAfter: 7200 }, 'You’ve started too many saves today'],
    [{ reason: 'read_bytes', scope: 'account' }, 'You’ve opened saves too many times today'],
    [{ reason: 'read_bytes', scope: 'global' }, 'The planner has reached its limit for today'],
    [{ reason: 'wake' }, 'Your account has reached a limit'],
    [{}, 'That was too much at once'],
  ] as const)('words the rate limit %o', (detail, title) => {
    expect(limited(detail)?.title).toBe(title)
  })

  it('says when to try again', () => {
    expect(limited({ reason: 'create_save', retryAfter: 7200 })?.text).toBe('Try again in 2 hours.')
    expect(limited({ reason: 'new_account' })?.text).toBe(
      'You can still plan in this browser. Try again later.',
    )
  })

  it('has no words for an error that names no reason, or is no refusal', () => {
    expect(refusalOf(new StorageError('full', 'browser storage'))).toBeNull()
    expect(refusalOf(new StorageError('unavailable', 'offline'))).toBeNull()
    expect(refusalOf(new Error('a bug'))).toBeNull()
  })
})
