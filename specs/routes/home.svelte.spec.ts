import { page } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import Home from '../../src/routes/+page.svelte'

// The placeholder home page is the one real component until the app shell
// lands (ticket 11). This proves the browser-mode project renders Svelte.
describe('the home page', () => {
  it('names the app in its heading', async () => {
    render(Home)

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('FM Squad Planner')
  })
})
