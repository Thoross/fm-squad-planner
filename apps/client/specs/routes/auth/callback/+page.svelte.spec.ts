import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { goto } from '$app/navigation'
import { session } from '#lib/auth/session.svelte.ts'
import Page from '../../../../src/routes/auth/callback/+page.svelte'

vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

afterEach(() => vi.restoreAllMocks())

describe('the sign-in callback', () => {
  it('waits for the session, then replaces itself with the page to go back to', async () => {
    let finish!: (url: string) => void
    vi.spyOn(session, 'start').mockReturnValue(new Promise((resolve) => (finish = resolve)))
    await render(Page)

    await expect.element(page.getByRole('status')).toHaveTextContent('Signing you in…')
    expect(goto).not.toHaveBeenCalled()

    finish('http://localhost/squad')
    await vi.waitFor(() =>
      expect(goto).toHaveBeenCalledExactlyOnceWith('http://localhost/squad', {
        replaceState: true,
      }),
    )
  })
})
