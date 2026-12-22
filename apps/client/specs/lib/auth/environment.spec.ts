import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { environmentFor } from '#lib/auth/environment.ts'

afterEach(() => vi.unstubAllEnvs())

describe('the hostname table', () => {
  it('never keeps a token in localStorage on the apex', () => {
    expect(environmentFor('fmsquad.app')?.kinde.useLocalStorage).toBe(false)
  })

  it.each([
    ['fmsquad.app', 'https://api.fmsquad.app', 'https://auth.fmsquad.app'],
    ['staging.fmsquad.app', 'https://api.staging.fmsquad.app', 'https://auth.staging.fmsquad.app'],
  ])('gives %s its own API and Kinde environment', (hostname, apiOrigin, domain) => {
    const environment = environmentFor(hostname)

    expect(environment?.apiOrigin).toBe(apiOrigin)
    expect(environment?.kinde).toMatchObject({ domain, audience: apiOrigin })
  })

  it.each(['fmsp-client-staging.example.workers.dev', '127.0.0.1', 'evil-fmsquad.app', ''])(
    'has no accounts on %j',
    (hostname) => {
      expect(environmentFor(hostname)).toBeNull()
    },
  )

  it('gives localhost a local API and staging’s Kinde in dev only', () => {
    expect(environmentFor('localhost')).toEqual({
      apiOrigin: 'http://localhost:8080',
      kinde: environmentFor('staging.fmsquad.app')?.kinde,
    })

    vi.stubEnv('DEV', false)
    expect(environmentFor('localhost')).toBeNull()
  })
})
