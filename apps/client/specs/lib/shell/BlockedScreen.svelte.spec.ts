import { page } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import BlockedScreen from '#lib/shell/BlockedScreen.svelte'

describe('the blocked screen', () => {
  it('says the browser is preventing the plan from being kept, and how to fix it', async () => {
    render(BlockedScreen)

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('This browser is preventing FM Squad Planner from keeping a plan')
    await expect.element(page.getByText(/^allow site data/)).toBeVisible()
  })
})
