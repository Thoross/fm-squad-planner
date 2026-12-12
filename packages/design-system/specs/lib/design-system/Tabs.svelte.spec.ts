// The tabs: one Tab stop on the selected tab, arrow keys move focus along the
// row and wrap, and Enter opens the focused tab (manual activation), so moving
// focus never swaps the view.
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import TabsHarness from './testing/TabsHarness.svelte'

const tab = (name: string) => page.getByRole('tab', { name })

describe('the tabs', () => {
  it('puts the one Tab stop on the selected tab', async () => {
    await render(TabsHarness)

    await expect.element(tab('4-4-2')).toHaveAttribute('aria-selected', 'true')
    await expect.element(tab('4-4-2')).toHaveAttribute('tabindex', '0')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('tabindex', '-1')
    await expect.element(tab('4-3-3')).toHaveAttribute('tabindex', '-1')
  })

  it('moves focus with the arrows, wrapping, without opening a tab', async () => {
    await render(TabsHarness)
    await userEvent.click(tab('4-4-2'))

    await userEvent.keyboard('{ArrowRight}')
    await expect.element(tab('4-2-3-1')).toHaveFocus()
    await expect.element(tab('4-4-2')).toHaveAttribute('aria-selected', 'true')
    await expect.element(page.getByText('Four at the back, two up top.')).toBeVisible()

    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    await expect.element(tab('4-3-3')).toHaveFocus()
  })

  it('opens the focused tab on Enter', async () => {
    await render(TabsHarness)
    await userEvent.click(tab('4-4-2'))

    await userEvent.keyboard('{ArrowRight}{Enter}')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('aria-selected', 'true')
    await expect.element(page.getByText('One up top.')).toBeVisible()
  })
})
