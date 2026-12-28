import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import OnlyHereBar from '#lib/shell/OnlyHereBar.svelte'

const { upload } = vi.hoisted(() => ({ upload: { offered: false, ask: vi.fn() } }))
vi.mock('#lib/storage/upload.svelte.ts', () => ({ upload }))

afterEach(() => {
  upload.offered = false
})

const bar = () => page.getByRole('region', { name: 'Only in this browser' })

describe('the bar over a save only this browser has', () => {
  it('shows nothing while no upload is offered', async () => {
    await render(OnlyHereBar)

    expect(bar().query()).toBeNull()
  })

  it('says so, and offers only Upload', async () => {
    upload.offered = true
    await render(OnlyHereBar)

    await expect.element(bar()).toMatchTextContent('This save exists only in this browser.')
    expect(bar().getByRole('button').elements()).toHaveLength(1)
    await bar().getByRole('button', { name: 'Upload' }).click()

    expect(upload.ask).toHaveBeenCalledTimes(1)
  })
})
