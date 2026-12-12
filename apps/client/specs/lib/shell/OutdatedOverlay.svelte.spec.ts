import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import OutdatedOverlay from '#lib/shell/OutdatedOverlay.svelte'

describe('the outdated overlay', () => {
  it('blocks the page until a full reload', async () => {
    await render(OutdatedOverlay)

    const dialog = page.getByRole('alertdialog', { name: 'A newer version is open' })
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog).toHaveAttribute('aria-modal', 'true')

    const reload = page.getByRole('link', { name: 'Reload' })
    await expect.element(reload).toHaveAttribute('href', location.href)
    await expect.element(reload).toHaveAttribute('data-sveltekit-reload')
  })

  it("doesn't close on Escape", async () => {
    await render(OutdatedOverlay)

    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('alertdialog')).toBeVisible()
  })
})
