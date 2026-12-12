import { describe, it, expect } from 'vite-plus/test'
import { missingAppConfig, missingKindeConfig, readAppConfig } from '@/http/config.ts'
import { DEFAULT_LIMITS } from '@/limits.ts'

const auth = {
  AUTH_ISSUER: 'https://auth.example.test',
  AUTH_AUDIENCE: 'https://api.example.test',
  AUTH_JWKS_URL: 'https://auth.example.test/.well-known/jwks',
}
const base = { ORIGIN_SECRET: 'current', ALLOWED_ORIGINS: 'https://example.test', ...auth }

describe('readAppConfig', () => {
  it('reads the current secret, the allowed origins and the auth values', () => {
    expect(readAppConfig(base)).toEqual({
      originSecrets: { current: 'current', previous: undefined },
      allowedOrigins: ['https://example.test'],
      auth: {
        issuer: 'https://auth.example.test',
        audience: 'https://api.example.test',
        jwksUrl: 'https://auth.example.test/.well-known/jwks',
      },
      limits: DEFAULT_LIMITS,
      kinde: undefined,
    })
  })

  it.each(Object.keys(auth))('leaves auth unset when %s is missing', (name) => {
    expect(readAppConfig({ ...base, [name]: '' }).auth).toBeUndefined()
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
      auth: undefined,
      limits: DEFAULT_LIMITS,
      kinde: undefined,
    })
  })

  it('reads the limit figures from the environment', () => {
    expect(readAppConfig({ ...base, NEW_ACCOUNTS_PER_DAY: '80' }).limits.newAccounts.max).toBe(80)
  })
})

const kinde = {
  KINDE_URL: 'https://fmsp.kinde.example',
  KINDE_CLIENT_ID: 'client-id',
  KINDE_CLIENT_SECRET: 'client-secret',
}

describe('the Kinde Management API credential', () => {
  it('reads the domain, client ID and secret', () => {
    expect(readAppConfig({ ...base, ...kinde }).kinde).toEqual({
      url: 'https://fmsp.kinde.example',
      clientId: 'client-id',
      clientSecret: 'client-secret',
    })
    expect(missingKindeConfig({ ...base, ...kinde })).toEqual([])
  })

  it.each(Object.keys(kinde))('leaves it unset, and names it, when %s is missing', (name) => {
    const env = { ...base, ...kinde, [name]: '' }
    expect(readAppConfig(env).kinde).toBeUndefined()
    expect(missingKindeConfig(env)).toEqual([name])
  })

  it('is not part of what makes requests fail closed', () => {
    expect(missingAppConfig(base)).toEqual([])
  })
})

describe('missingAppConfig', () => {
  it('names nothing when every value is set', () => {
    expect(missingAppConfig(base)).toEqual([])
  })

  it('names the origin secret when it is absent', () => {
    expect(missingAppConfig({ ...base, ORIGIN_SECRET: undefined })).toEqual(['ORIGIN_SECRET'])
  })

  it('names the allowlist when it is blank', () => {
    expect(missingAppConfig({ ...base, ALLOWED_ORIGINS: ' , ' })).toEqual(['ALLOWED_ORIGINS'])
  })

  it('names each auth value that is absent', () => {
    expect(missingAppConfig({ ...base, AUTH_ISSUER: '', AUTH_JWKS_URL: undefined })).toEqual([
      'AUTH_ISSUER',
      'AUTH_JWKS_URL',
    ])
  })
})
