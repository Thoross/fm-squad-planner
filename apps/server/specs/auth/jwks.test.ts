import { describe, expect, it } from 'vite-plus/test'
import { DEFAULT_MAX_AGE_MS, MAX_MAX_AGE_MS, maxAgeMs } from '@/auth/jwks.ts'

// How the JWKS cache reads Cache-Control. The cache itself is covered through
// the verifier, in specs/auth/verifier.test.ts.
describe('maxAgeMs', () => {
  it.each([
    ['max-age=60', 60_000],
    ['public, max-age=3600, must-revalidate', 3_600_000],
    ['MAX-AGE=5', 5_000],
    ['max-age=0', 0],
    ['no-store', 0],
    ['no-cache, max-age=600', 0],
  ])('reads %s as %d ms', (header, expected) => {
    expect(maxAgeMs(header)).toBe(expected)
  })

  it.each([
    ['max-age=3601', 'max-age=3601'],
    ['a year', 'max-age=31536000'],
    ['a 400-digit max-age', `max-age=${'9'.repeat(400)}`],
  ])('caps %s at an hour, so a removed key is trusted no longer than that', (_label, header) => {
    expect(maxAgeMs(header)).toBe(MAX_MAX_AGE_MS)
  })

  it.each([null, 'public', 'max-age=soon', 'max-age=-1', 'max-age='])(
    'falls back to the default for %s',
    (header) => {
      expect(maxAgeMs(header)).toBe(DEFAULT_MAX_AGE_MS)
    },
  )
})
