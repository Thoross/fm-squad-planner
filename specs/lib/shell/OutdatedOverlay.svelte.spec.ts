import { page, userEvent } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import OutdatedOverlay from '#lib/shell/OutdatedOverlay.svelte'

describe('the outdated overlay', () => {
  it('blocks the page until a full reload', async () => {
    render(OutdatedOverlay)

    const dialog = page.getByRole('dialog', { name: 'A newer version is open' })
    await expect.element(dialog).toBeVisible()
    expect(document.querySelector('dialog')?.matches(':modal')).toBe(true)

    const reload = page.getByRole('link', { name: 'Reload' })
    await expect.element(reload).toHaveAttribute('href', location.href)
    await expect.element(reload).toHaveAttribute('data-sveltekit-reload')
  })

  it("doesn't close on Escape", async () => {
    render(OutdatedOverlay)

    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('dialog')).toBeVisible()
  })
})
