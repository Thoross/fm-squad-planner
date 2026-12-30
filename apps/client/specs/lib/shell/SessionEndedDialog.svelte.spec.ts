// *You've been signed out* (ADR 0025 §7).
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { session } from '#lib/auth/session.svelte.ts'
import { importReview } from '#lib/import/import-review.svelte.ts'
import SessionEndedDialog from '#lib/shell/SessionEndedDialog.svelte'
import { loaded } from '#specs/fixtures/loaded.ts'
import { inAccount, rename } from '../save/testing/accountFixtures'
import { named } from '../save/testing/holds'

const { goto } = vi.hoisted(() => ({ goto: vi.fn(() => Promise.resolve()) }))
vi.mock('$app/navigation', () => ({ goto }))
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/squad') } }))

const dialog = () => page.getByRole('alertdialog')
const again = () => page.getByRole('button', { name: 'Sign in again' })
const without = () => page.getByRole('button', { name: 'Continue without an account' })

const ended = async () => {
  const { save } = await inAccount([named('First career')])
  const leave = vi.spyOn(save, 'continueWithoutAccount').mockResolvedValue()
  await render(SessionEndedDialog, { save })
  expect(dialog().query()).toBeNull()
  session.expired = true
  return { save, leave }
}

beforeEach(() => {
  vi.spyOn(session, 'signIn').mockResolvedValue()
})

afterEach(() => {
  session.expired = false
  session.signInFailed = false
  importReview.guarded = false
  vi.restoreAllMocks()
  goto.mockClear()
})

describe('a session that ends by itself', () => {
  it('blocks an account save until the user signs in again, coming back here', async () => {
    await ended()

    await expect.element(dialog().getByText('You’ve been signed out')).toBeVisible()
    await expect.element(dialog().getByText(/carry on with “First career”\./)).toBeVisible()
    // Nothing was unsent.
    expect(dialog().getByText(/kept/).query()).toBeNull()
    await userEvent.keyboard('{Escape}')
    await expect.element(again()).toHaveFocus()
    await again().click()

    expect(session.signIn).toHaveBeenCalledExactlyOnceWith('/squad')
  })

  it('says unsent changes are kept, and stores them before it leaves to sign in', async () => {
    const { save } = await ended()
    save.kept.stored = true
    let stored!: () => void
    vi.spyOn(save.kept, 'settled').mockReturnValue(new Promise((resolve) => (stored = resolve)))

    await expect
      .element(
        dialog().getByText(/Your last few changes are kept and will be saved when you’re back\./),
      )
      .toBeVisible()
    await again().click()
    expect(session.signIn).not.toHaveBeenCalled()
    stored()

    await vi.waitFor(() => expect(session.signIn).toHaveBeenCalledOnce())
  })

  it('continues without an account at once when everything was sent', async () => {
    const { leave } = await ended()

    await without().click()

    await vi.waitFor(() => expect(leave).toHaveBeenCalledOnce())
    expect(goto).toHaveBeenCalledExactlyOnceWith('/')
  })

  it('asks again, saying how many changes would go', async () => {
    const { save, leave } = await ended()
    rename(save)

    await without().click()

    await expect
      .element(dialog().getByText('1 change hasn’t reached your account and will be lost.'))
      .toBeVisible()
    await expect.element(again()).toHaveFocus()
    expect(leave).not.toHaveBeenCalled()
    await page.getByRole('button', { name: 'Continue anyway' }).click()

    await vi.waitFor(() => expect(leave).toHaveBeenCalledOnce())
  })

  it('says an import under review won’t be kept, and lets the page go', async () => {
    importReview.guarded = true
    await ended()

    await expect
      .element(
        dialog().getByText(
          /The import you were reviewing won’t be kept\. You’ll need to add it again\./,
        ),
      )
      .toBeVisible()
    await again().click()

    expect(importReview.guarded).toBe(false)
  })

  it('keeps the review when sign-in can’t start', async () => {
    importReview.guarded = true
    vi.mocked(session.signIn).mockImplementation(async () => {
      session.signInFailed = true
    })
    await ended()

    await again().click()

    await vi.waitFor(() => expect(session.signIn).toHaveBeenCalled())
    expect(importReview.guarded).toBe(true)
  })

  it('says nothing over a save only this browser has', async () => {
    const save = loaded()
    save.mode = 'local'
    session.expired = true
    await render(SessionEndedDialog, { save })

    expect(dialog().query()).toBeNull()
  })
})
