// An icon by its Figma name: decorative unless labelled, sized from a short
// scale, and coloured by its parent's text colour.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import Icon from '#lib/design-system/Icon.svelte'

const svg = () => document.querySelector('svg')!

describe('an icon', () => {
  it('is decorative by default, 16px, in the text colour', async () => {
    await render(Icon, { name: 'check' })

    expect(svg().getAttribute('aria-hidden')).toBe('true')
    expect(svg().getAttribute('role')).toBeNull()
    expect(svg().dataset.icon).toBe('check')
    expect(svg().getAttribute('width')).toBe('16')
    expect(svg().getAttribute('stroke')).toBe('currentColor')
  })

  it('is an image named by its label', async () => {
    await render(Icon, { name: 'circle-question-mark', label: 'Maybe', size: 'sm' })

    const icon = page.getByRole('img', { name: 'Maybe' })
    await expect.element(icon).toBeInTheDocument()
    expect(icon.element().getAttribute('aria-hidden')).toBeNull()
    expect(icon.element().getAttribute('width')).toBe('14')
  })
})
