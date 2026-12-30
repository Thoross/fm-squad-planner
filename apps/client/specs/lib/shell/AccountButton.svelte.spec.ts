import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { session } from '#lib/auth/session.svelte.ts'
import AccountButton from '#lib/shell/AccountButton.svelte'

afterEach(() => {
  session.status = { kind: 'signed-out' }
  vi.restoreAllMocks()
})

const button = (name: string) => page.getByRole('button', { name, exact: true })
const link = (name: string) => page.getByRole('link', { name, exact: true })

describe('the account button', () => {
  it('offers both ways in when signed out, and says what an account adds', async () => {
    const signUp = vi.spyOn(session, 'signUp').mockResolvedValue()
    const signIn = vi.spyOn(session, 'signIn').mockResolvedValue()
    await render(AccountButton, { returnTo: '/squad' })
    await button('Sign in').click()

    const panel = page.getByRole('dialog', { name: 'Sign in' })
    await expect.element(panel.getByText("You're not signed in")).toBeVisible()
    await expect.element(panel.getByText(/up to 3 saves/)).toBeVisible()

    await button('Create an account').click()
    expect(signUp).toHaveBeenCalledExactlyOnceWith('/squad')
    await button('I have an account').click()
    expect(signIn).toHaveBeenCalledExactlyOnceWith('/squad')
  })

  it('is a blank, disabled circle while the session is checked', async () => {
    session.status = { kind: 'restoring' }
    await render(AccountButton, { returnTo: '/' })

    await expect.element(button('Checking your account')).toBeDisabled()
    expect(page.getByText('Sign in').query()).toBeNull()
  })

  it('says accounts are not available, in its name and its tooltip', async () => {
    session.status = { kind: 'unavailable' }
    await render(AccountButton, { returnTo: '/' })

    const inert = button("Accounts aren't available on this site")
    await expect.element(inert).toHaveAttribute('aria-disabled', 'true')
    await expect.element(inert).toHaveAttribute('title', "Accounts aren't available on this site")
  })

  it('shows the email’s initial when signed in, and goes to the account', async () => {
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: 'sam@example.com' }
    await render(AccountButton, { returnTo: '/' })

    const account = link('Account: sam@example.com')
    await expect.element(account).toHaveTextContent('S')
    await expect.element(account).toHaveAttribute('href', '/account')
  })

  it('shows a glyph when the email is missing', async () => {
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
    await render(AccountButton, { returnTo: '/' })

    await expect.element(link('Account')).toHaveAttribute('href', '/account')
    expect(link('Account').element().querySelector('svg')).not.toBeNull()
  })
})
