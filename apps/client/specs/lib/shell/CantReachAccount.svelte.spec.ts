import { page } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import CantReachAccount from '#lib/shell/CantReachAccount.svelte'

describe('CantReachAccount', () => {
  it('offers Retry, and a way on without the account', async () => {
    const onretry = vi.fn()
    const oncontinue = vi.fn()
    await render(CantReachAccount, { onretry, oncontinue })

    await expect
      .element(page.getByRole('heading', { name: "Can't reach your account" }))
      .toBeVisible()
    await page.getByRole('button', { name: 'Retry' }).click()
    await page.getByRole('button', { name: 'Continue without an account' }).click()

    expect(onretry).toHaveBeenCalledOnce()
    expect(oncontinue).toHaveBeenCalledOnce()
  })

  it('retries by itself once the browser is back online', async () => {
    const onretry = vi.fn()
    await render(CantReachAccount, { onretry, oncontinue: vi.fn() })

    window.dispatchEvent(new Event('online'))

    expect(onretry).toHaveBeenCalledOnce()
  })

  it('says why, where the account gave a reason', async () => {
    const refusal = { title: 'You’ve opened saves too many times today', text: 'Try again later.' }
    await render(CantReachAccount, { refusal, onretry: vi.fn(), oncontinue: vi.fn() })

    await expect.element(page.getByRole('heading', { name: refusal.title })).toBeVisible()
    await expect.element(page.getByText('Try again later.')).toBeVisible()
  })
})
