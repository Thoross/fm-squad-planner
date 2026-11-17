import { page } from 'vitest/browser'
import { expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import Page from '../../../../src/routes/(app)/budget/+page.svelte'

it('names the screen', async () => {
  render(Page)

  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Budget')
})
