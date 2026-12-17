// A pressed toggle that confirms a state shows the check icon, drawn by the
// component as Button draws its icons, rather than a ✓ typed into the label.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import ToggleHarness from './testing/ToggleHarness.svelte'

const icon = () => document.querySelector('[data-slot="toggle"] svg')

describe('the check', () => {
  it('shows while pressed, hidden from the accessible name', async () => {
    await render(ToggleHarness, { pressed: true, check: true })

    const toggle = page.getByRole('button', { name: 'Sell', exact: true })
    await expect.element(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(icon()?.getAttribute('aria-hidden')).toBe('true')
  })

  it('sits before the label', async () => {
    await render(ToggleHarness, { pressed: true, check: true })

    const text = [...document.querySelector('[data-slot="toggle"]')!.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() === 'Sell',
    )!
    const range = document.createRange()
    range.selectNodeContents(text)
    expect(icon()!.getBoundingClientRect().right).toBeLessThanOrEqual(
      range.getBoundingClientRect().left,
    )
  })

  it('is not drawn while unpressed', async () => {
    await render(ToggleHarness, { pressed: false, check: true })
    expect(icon()).toBeNull()
  })

  it('is not drawn without `check`', async () => {
    await render(ToggleHarness, { pressed: true })
    expect(icon()).toBeNull()
  })
})
