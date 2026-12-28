// Who gets into the account routes (ADR 0009 §1, ADR 0026 §1).
import { page } from 'vite-plus/test/browser'
import { createRawSnippet } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { session } from '#lib/auth/session.svelte.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { named } from '#specs/lib/save/testing/holds.ts'
import Layout from '../../../src/routes/(account)/+layout.svelte'
import { bootWith } from '../testing/mock-account-save'

const { goto } = vi.hoisted(() => ({ goto: vi.fn().mockResolvedValue(undefined) }))
vi.mock('$app/navigation', () => ({ goto }))
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/saves') } }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../testing/mock-account-save')).mockAccountSave(importOriginal),
)

const children = createRawSnippet(() => ({ render: () => '<p>The screen</p>' }))
const show = () => render(Layout, { children, params: {}, data: {} })
const screen = () => page.getByText('The screen')

beforeEach(() => {
  session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
  vi.spyOn(session, 'signIn').mockResolvedValue()
})

afterEach(() => {
  session.status = { kind: 'signed-out' }
  session.unreachable = false
  session.expired = false
  vi.restoreAllMocks()
  goto.mockClear()
})

describe('the account layout', () => {
  it('shows the screen under the header, signed in', async () => {
    await bootWith(activeSave, [named('First career')])
    await show()

    await expect.element(page.getByRole('banner')).toBeVisible()
    await expect.element(page.getByRole('main')).toHaveTextContent('The screen')
  })

  it('goes straight to sign-in and back, giving up this history entry first', async () => {
    session.status = { kind: 'signed-out' }
    await bootWith(activeSave, [], [named('First career')])
    await show()

    await vi.waitFor(() => expect(session.signIn).toHaveBeenCalledExactlyOnceWith('/saves'))
    expect(goto).toHaveBeenCalledExactlyOnceWith('/', { replaceState: true })
    expect(goto.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(session.signIn).mock.invocationCallOrder[0],
    )
    expect(screen().query()).toBeNull()
  })

  it.each([
    ['with a save', [named('First career')]],
    ['without one', []],
  ])('shows a neutral placeholder while the session is restored, %s', async (_, browser) => {
    session.status = { kind: 'restoring' }
    await bootWith(activeSave, [], browser)
    await show()

    await expect.element(page.getByRole('banner')).toBeVisible()
    expect(screen().query()).toBeNull()
    expect(page.getByText(/sign/i).query()).toBeNull()
    expect(session.signIn).not.toHaveBeenCalled()
  })

  it('lets the screen decide where to go with no save', async () => {
    await bootWith(activeSave, [])
    await show()

    await expect.element(screen()).toBeInTheDocument()
  })

  it('keeps an account save’s screen when the session ended by itself', async () => {
    session.status = { kind: 'signed-out' }
    session.expired = true
    await bootWith(activeSave, [named('First career')])
    await show()

    await expect.element(screen()).toBeVisible()
    expect(page.getByText('Your session has ended').query()).toBeNull()
    expect(session.signIn).not.toHaveBeenCalled()
  })

  it('says a session ended by itself over a save only this browser has', async () => {
    session.status = { kind: 'signed-out' }
    session.expired = true
    await bootWith(activeSave, [], [named('First career')])
    await show()

    await expect.element(page.getByText('Your session has ended')).toBeVisible()
    expect(session.signIn).not.toHaveBeenCalled()
    await page.getByRole('button', { name: 'Sign in again' }).click()

    expect(session.signIn).toHaveBeenCalledExactlyOnceWith('/saves')
  })

  it('goes straight to sign-in when the session ended before a save opened', async () => {
    session.status = { kind: 'signed-out' }
    session.expired = true
    await bootWith(activeSave, [])
    await show()

    await vi.waitFor(() => expect(session.signIn).toHaveBeenCalledExactlyOnceWith('/saves'))
  })

  it('says a session ended by itself while here with no save, and goes nowhere', async () => {
    await bootWith(activeSave, [])
    await show()
    await expect.element(screen()).toBeInTheDocument()

    session.expired = true
    session.status = { kind: 'signed-out' }

    await expect.element(page.getByText('Your session has ended')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Go to the planner' }))
      .toHaveAttribute('href', '/')
    expect(session.signIn).not.toHaveBeenCalled()
    expect(goto).not.toHaveBeenCalled()
  })

  it('offers Retry when sign-in can’t be reached, or the planner without it', async () => {
    session.status = { kind: 'restoring' }
    session.unreachable = true
    const retry = vi.spyOn(session, 'retry').mockResolvedValue()
    await show()

    await page.getByRole('button', { name: 'Retry' }).click()
    expect(retry).toHaveBeenCalledOnce()
    await page.getByRole('button', { name: 'Continue without an account' }).click()

    expect(goto).toHaveBeenCalledWith('/')
  })

  it.each([
    ['with a save', [named('First career')]],
    ['without one', []],
  ])('says so where there are no accounts, %s', async (_, browser) => {
    session.status = { kind: 'unavailable' }
    await bootWith(activeSave, [], browser)
    await show()

    await expect.element(page.getByText("Accounts aren't available on this site.")).toBeVisible()
    expect(session.signIn).not.toHaveBeenCalled()
  })
})
