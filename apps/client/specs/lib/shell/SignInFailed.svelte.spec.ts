import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { session } from '#lib/auth/session.svelte.ts'
import SignInFailed from '#lib/shell/SignInFailed.svelte'

afterEach(() => {
  session.signInFailed = false
})

describe('the failed sign-in toast', () => {
  it('shows only after a failure, until dismissed', async () => {
    await render(SignInFailed)
    expect(page.getByRole('alert').query()).toBeNull()

    session.signInFailed = true
    await expect
      .element(page.getByRole('alert').getByText("Sign-in didn't complete."))
      .toBeVisible()

    await page.getByRole('button', { name: 'Dismiss' }).click()
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
  })
})
