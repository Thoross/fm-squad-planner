import { describe, it, expect } from 'vitest'
import { missingAppConfig, readAppConfig } from '@/http/config.ts'

const base = { ORIGIN_SECRET: 'current', ALLOWED_ORIGINS: 'https://example.test' }

describe('readAppConfig', () => {
  it('reads the current secret and the allowed origins', () => {
    expect(readAppConfig(base)).toEqual({
      originSecrets: { current: 'current', previous: undefined },
      allowedOrigins: ['https://example.test'],
    })
  })

  it('reads the previous secret for a rotation', () => {
    const config = readAppConfig({ ...base, ORIGIN_SECRET_PREVIOUS: 'old' })
    expect(config.originSecrets).toEqual({ current: 'current', previous: 'old' })
  })

  it('splits the origin list on commas and trims each entry', () => {
    const config = readAppConfig({
      ...base,
      ALLOWED_ORIGINS: ' https://a.test , http://localhost:5173 ,',
    })
    expect(config.allowedOrigins).toEqual(['https://a.test', 'http://localhost:5173'])
  })

  it('does not throw when values are missing; it leaves them unset for the pipeline to fail closed', () => {
    expect(readAppConfig({})).toEqual({
      originSecrets: { current: undefined, previous: undefined },
      allowedOrigins: [],
    })
  })
})

describe('missingAppConfig', () => {
  it('names nothing when both values are set', () => {
    expect(missingAppConfig(base)).toEqual([])
  })

  it('names the origin secret when it is absent', () => {
    expect(missingAppConfig({ ALLOWED_ORIGINS: 'https://example.test' })).toEqual(['ORIGIN_SECRET'])
  })

  it('names the allowlist when it is blank', () => {
    expect(missingAppConfig({ ORIGIN_SECRET: 'x', ALLOWED_ORIGINS: ' , ' })).toEqual([
      'ALLOWED_ORIGINS',
    ])
  })
})
