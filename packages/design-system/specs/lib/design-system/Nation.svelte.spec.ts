// A nation shown anywhere (ADR 0013 §6), in real Chromium.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import Nation from '#lib/design-system/Nation.svelte'

const flag = () => document.querySelector('[data-slot="nation"] img')

describe('full size', () => {
  it('is the flag and the name, read as text', async () => {
    await render(Nation, { code: 'GB-ENG' })
    await expect.element(page.getByText('England')).toBeVisible()
    await expect.element(page.getByRole('img')).not.toBeInTheDocument()
    await expect.poll(() => flag()?.getAttribute('src')).toMatch(/gb-eng/)
  })
})

describe('dense', () => {
  it('shows the trigramme beside the flag', async () => {
    await render(Nation, { code: 'NL', dense: true })
    await expect.element(page.getByText('NED')).toBeVisible()
    await expect.poll(() => flag()?.getAttribute('src')).toMatch(/nl/)
  })

  it('is one image whose accessible name and tooltip are the full name', async () => {
    await render(Nation, { code: 'NL', dense: true })
    const nation = page.getByRole('img', { name: 'Netherlands' })
    await expect.element(nation).toHaveAccessibleName('Netherlands')
    await expect.element(nation).toHaveAttribute('title', 'Netherlands')
  })
})

describe('the flag', () => {
  it('is decorative, because the name is beside it', async () => {
    await render(Nation, { code: 'BR' })
    await expect.poll(() => flag()?.getAttribute('alt')).toBe('')
    const box = document.querySelector('[data-slot="flag"]')!
    expect(box.getAttribute('aria-hidden')).toBe('true')
    expect(box.hasAttribute('title')).toBe(false)
  })

  it('is left out for a code the catalogue does not hold, which is shown as it is', async () => {
    await render(Nation, { code: 'ZZ' })
    await expect.element(page.getByText('ZZ')).toBeVisible()
    expect(document.querySelector('[data-slot="flag"]')).toBeNull()
  })
})
