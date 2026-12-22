import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { SEAM_MARKER, openSeam } from '#lib/auth/seam.ts'
import project from '../../../package.json' with { type: 'json' }
import { jwt } from './testing/jwt'

afterEach(() => {
  localStorage.removeItem(SEAM_MARKER)
  vi.restoreAllMocks()
})

describe('the token seam', () => {
  it('carries the marker the CI check looks for', () => {
    expect(project.scripts['check:seam']).toContain(` ${SEAM_MARKER} `)
  })

  it('signs in as whoever the test’s token names', async () => {
    const token = jwt({ sub: 'kp_test', email: 'test@example.com' })
    localStorage.setItem(SEAM_MARKER, token)

    expect((await openSeam().restore()).identity).toEqual({
      userId: 'kp_test',
      email: 'test@example.com',
    })
    expect(await openSeam().token({ force: false })).toBe(token)
  })

  it('stands in for a token with no email claim', async () => {
    localStorage.setItem(SEAM_MARKER, jwt({ sub: 'kp_test' }))

    expect((await openSeam().restore()).identity).toEqual({ userId: 'kp_test', email: null })
  })

  it('has no session without a token', async () => {
    expect((await openSeam().restore()).identity).toBeNull()
    await expect(openSeam().token({ force: true })).rejects.toMatchObject({
      kind: 'unauthenticated',
    })
  })

  it('goes straight to the callback, and home on sign-out', async () => {
    const go = vi.spyOn(window, 'open').mockReturnValue(null)
    localStorage.setItem(SEAM_MARKER, jwt({ sub: 'kp_test' }))
    const seam = openSeam()

    await seam.redirectToSignIn({ returnTo: '/squad' })
    await seam.redirectToSignUp({ returnTo: '/' })
    await seam.redirectToSignOut()

    expect(go.mock.calls).toEqual([
      ['/auth/callback?returnTo=%2Fsquad', '_self'],
      ['/auth/callback?returnTo=%2F', '_self'],
      ['/', '_self'],
    ])
    expect(localStorage.getItem(SEAM_MARKER)).toBeNull()
  })
})
