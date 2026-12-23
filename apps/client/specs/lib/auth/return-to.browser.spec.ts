import { describe, expect, it } from 'vite-plus/test'
import { returnUrl } from '#lib/auth/return-to.ts'

const home = `${location.origin}/`

describe('where a sign-in goes back to', () => {
  it.each(['/squad', '/transfers?x=1#y', '/account', '/saves'])('follows %s', (path) => {
    expect(returnUrl(path, true)).toBe(location.origin + path)
  })

  it.each([
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/',
    'javascript:alert(1)',
    '//',
    '',
    null,
    undefined,
    7,
  ])('goes home rather than to %j', (returnTo) => {
    expect(returnUrl(returnTo, true)).toBe(home)
  })

  it('stays on this origin for a path that normalises to a host', () => {
    expect(new URL(returnUrl('/.//evil.example', true)).origin).toBe(location.origin)
  })

  it('goes home rather than back to the callback', () => {
    expect(returnUrl('/auth/callback', true)).toBe(home)
  })

  it('goes home from an account route when the sign-in failed, which would loop', () => {
    expect(returnUrl('/account', false)).toBe(home)
    expect(returnUrl('/saves', false)).toBe(home)
    expect(returnUrl('/squad', false)).toBe(`${location.origin}/squad`)
  })
})
