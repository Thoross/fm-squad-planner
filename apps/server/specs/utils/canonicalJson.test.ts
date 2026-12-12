import { describe, expect, it } from 'vite-plus/test'
import { canonicalJson } from '@/utils/canonicalJson.ts'

describe('canonicalJson', () => {
  it('sorts object keys at every depth and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    )
  })

  it('serialises two values that differ only in key order identically', () => {
    expect(canonicalJson({ x: 1, y: [1, 2] })).toBe(canonicalJson({ y: [1, 2], x: 1 }))
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]))
  })

  it('serialises scalars as JSON does', () => {
    expect(canonicalJson('a')).toBe('"a"')
    expect(canonicalJson(2)).toBe('2')
    expect(canonicalJson(null)).toBe('null')
  })
})
