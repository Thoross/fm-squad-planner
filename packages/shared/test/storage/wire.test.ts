import { describe, it, expect, vi } from 'vite-plus/test'
import {
  errorEnvelopeSchema,
  isStorageError,
  STORAGE_ERROR_KINDS,
  StorageError,
  WIRE_VERSION,
} from '../../src/storage.js'

describe('the wire', () => {
  it('is at WIRE_VERSION 5, since a save gained a name', () => {
    expect(WIRE_VERSION).toBe(5)
  })

  it('has five failure kinds, outdated among them', () => {
    expect(STORAGE_ERROR_KINDS).toEqual([
      'unavailable',
      'full',
      'unauthenticated',
      'outdated',
      'rate_limited',
    ])
    const error = new StorageError('outdated', 'stored schema_version 3 > 2')
    expect(isStorageError(error)).toBe(true)
    expect(error.kind).toBe('outdated')
    expect(error).toBeInstanceOf(Error)
  })

  it('carries what a refusal says beyond its kind', () => {
    const detail = { reason: 'read_bytes', scope: 'global', retryAfter: 90 } as const
    expect(new StorageError('rate_limited', 'over a daily limit', detail)).toMatchObject(detail)
  })
})

describe('the error envelope', () => {
  it.each([
    { kind: 'unavailable', message: 'internal error' },
    { kind: 'full', reason: 'save_count', message: 'this account already holds 3 saves' },
    { kind: 'rate_limited', reason: 'batches', scope: 'account', message: 'over a limit' },
    { kind: 'not_found', message: 'save not found' },
    { kind: 'key_reused', message: 'batch_id was used for a different request' },
    { kind: 'malformed', message: 'expected a JSON object' },
    { kind: 'precondition_required', message: 'If-Match is missing' },
  ])('reads $kind', (error) => {
    expect(errorEnvelopeSchema.parse({ error })).toEqual({ error })
  })

  it('keeps the kind when a later API sends a reason or scope this build does not know', () => {
    const { error } = errorEnvelopeSchema.parse({
      error: { kind: 'rate_limited', reason: 'exports', scope: 'club', message: 'over a limit' },
    })
    expect(error.kind).toBe('rate_limited')
    expect(error.reason).toBeUndefined()
    expect(error.scope).toBeUndefined()
  })

  it('refuses a kind it does not know', () => {
    const error = { kind: 'teapot', message: 'short and stout' }
    expect(errorEnvelopeSchema.safeParse({ error }).success).toBe(false)
  })
})
