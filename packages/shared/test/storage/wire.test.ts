import { describe, it, expect, vi } from 'vite-plus/test'
import {
  isStorageError,
  STORAGE_ERROR_KINDS,
  StorageError,
  WIRE_VERSION,
} from '../../src/storage.js'

describe('the wire', () => {
  it('is at WIRE_VERSION 5, since a save gained a name', () => {
    expect(WIRE_VERSION).toBe(5)
  })

  it('has four failure kinds, outdated among them', () => {
    expect(STORAGE_ERROR_KINDS).toEqual(['unavailable', 'full', 'unauthenticated', 'outdated'])
    const error = new StorageError('outdated', 'stored schema_version 3 > 2')
    expect(isStorageError(error)).toBe(true)
    expect(error.kind).toBe('outdated')
    expect(error).toBeInstanceOf(Error)
  })
})
