// The shell header: a navy band whose context line names the club and season,
// its controls drawn dark, the current screen marked, and the account last.
import { page } from 'vitest/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import ShellHeaderHarness from './testing/ShellHeaderHarness.svelte'
import { tokenIn } from './testing/colour.ts'

afterEach(() => delete document.documentElement.dataset.theme)

describe('the shell header', () => {
  it('names the club and season, and marks the current screen', async () => {
    render(ShellHeaderHarness)

    await expect.element(page.getByText('Club A · 2025/26')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Depth chart' }))
      .toHaveAttribute('aria-current', 'page')
    await expect
      .element(page.getByRole('link', { name: 'Squad' }))
      .not.toHaveAttribute('aria-current')
  })

  it('shows the past-club banner on the context line', async () => {
    render(ShellHeaderHarness, { banner: 'You left Club A on 30/6/2027.' })

    await expect.element(page.getByText('You left Club A on 30/6/2027.')).toBeVisible()
  })

  it('is navy in light, with its contents drawn dark', async () => {
    document.documentElement.dataset.theme = 'light'
    render(ShellHeaderHarness)

    const header = page.getByRole('banner').element()
    const probe = document.createElement('i')
    probe.style.color = tokenIn('light', '--chrome-bg')
    document.body.append(probe)
    expect(getComputedStyle(header).backgroundColor).toBe(getComputedStyle(probe).color)
    probe.remove()
    expect(header.querySelector('[data-theme="dark"]')).not.toBeNull()
  })

  it('names the account button, round and last', async () => {
    render(ShellHeaderHarness)

    await expect.element(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible()
    const last = page.getByRole('button', { name: 'Account: Jo Doe' }).element()
    expect(parseFloat(getComputedStyle(last).borderTopLeftRadius)).toBeGreaterThan(10)
    expect(last.parentElement!.lastElementChild).toBe(last)
  })

  it('draws with nothing but its context', async () => {
    render(ShellHeaderHarness, { bare: true })

    await expect.element(page.getByText('Club A · 2025/26')).toBeVisible()
  })
})
