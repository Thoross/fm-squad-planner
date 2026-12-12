import { page } from 'vite-plus/test/browser'
import { expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import Page from '../../../../src/routes/(app)/transfers/+page.svelte'

it('names the screen', async () => {
  await render(Page)

  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Transfers')
})
