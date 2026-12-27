import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import ServerWait from '#lib/shell/ServerWait.svelte'

describe('ServerWait', () => {
  // On the real clock: `expect.element` polls on it.
  it('says what it waits for, then owns up to the server after 1.5 s', async () => {
    await render(ServerWait, { waiting: 'Loading your saves…' })
    const start = performance.now()
    const status = page.getByRole('status')
    await expect.element(status).toHaveTextContent('Loading your saves…')

    await expect
      .element(status, { timeout: 4_000 })
      .toHaveTextContent('Waking up the server — this can take a few seconds')

    expect(performance.now() - start).toBeGreaterThan(1_300)
  })
})
