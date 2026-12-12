// A flag on its own names its nation, and in light casts `shadow-flag` so a
// pale flag keeps its edge.
import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import Flag from '#lib/design-system/Flag.svelte'
import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'

afterEach(() => delete document.documentElement.dataset.theme)

describe('a flag', () => {
  it('is an image named by its nation', async () => {
    await render(Flag, { code: 'JP' })

    const flag = page.getByRole('img', { name: 'Japan' })
    await expect.element(flag).toHaveAttribute('title', 'Japan')
  })

  it('falls back to the code for a nation the catalogue does not hold', async () => {
    await render(Flag, { code: 'ZZ' as NationCode })

    await expect.element(page.getByRole('img', { name: 'ZZ' })).toBeInTheDocument()
  })

  it('casts a shadow in light and none in dark', async () => {
    document.documentElement.dataset.theme = 'light'
    await render(Flag, { code: 'GB-ENG' })
    const flag = page.getByRole('img', { name: 'England' }).element()
    expect(getComputedStyle(flag).boxShadow).not.toBe('none')

    document.documentElement.dataset.theme = 'dark'
    expect(getComputedStyle(flag).boxShadow).toBe('none')
  })
})
