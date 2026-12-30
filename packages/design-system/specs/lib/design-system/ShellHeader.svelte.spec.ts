// The shell header: a navy band whose context line names the club and season,
// its controls drawn dark, the current screen marked, and the account last.
// Narrower than 768px the nav takes its own row and scrolls inside it.
import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import ShellHeaderHarness from './testing/ShellHeaderHarness.svelte'
import { tokenIn } from './testing/colour.ts'

afterEach(async () => {
  delete document.documentElement.dataset.theme
  await page.viewport(1280, 720)
})

describe('the shell header', () => {
  it('names the club and season, and marks the current screen', async () => {
    await render(ShellHeaderHarness)

    await expect.element(page.getByText('Club A · 2025/26')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Depth chart' }))
      .toHaveAttribute('aria-current', 'page')
    await expect
      .element(page.getByRole('link', { name: 'Squad' }))
      .not.toHaveAttribute('aria-current')
  })

  it('shows the past-club banner on the context line', async () => {
    await render(ShellHeaderHarness, { banner: 'You left Club A on 30/6/2027.' })

    await expect.element(page.getByText('You left Club A on 30/6/2027.')).toBeVisible()
  })

  it('is navy in light, with its contents drawn dark', async () => {
    document.documentElement.dataset.theme = 'light'
    await render(ShellHeaderHarness)

    const header = page.getByRole('banner').element()
    const probe = document.createElement('i')
    probe.style.color = tokenIn('light', '--chrome-bg')
    document.body.append(probe)
    expect(getComputedStyle(header).backgroundColor).toBe(getComputedStyle(probe).color)
    probe.remove()
    expect(header.querySelector('[data-theme="dark"]')).not.toBeNull()
  })

  it('names the account button, round and last', async () => {
    await render(ShellHeaderHarness)

    await expect.element(page.getByRole('button', { name: 'Account', exact: true })).toBeVisible()
    const last = page.getByRole('button', { name: 'Account: Jo Doe' }).element()
    expect(parseFloat(getComputedStyle(last).borderTopLeftRadius)).toBeGreaterThan(10)
    expect(last.parentElement!.lastElementChild).toBe(last)
  })

  it('makes the account button a link, with a glyph for its initials', async () => {
    await page.viewport(375, 700)
    await render(ShellHeaderHarness, { linked: true })

    const link = page.getByRole('link', { name: 'Your account' })
    await expect.element(link).toHaveAttribute('href', '#account')
    expect(link.element().querySelector('[data-testid="glyph"]')).not.toBeNull()
    // As tall as the buttons beside it, and 44px to touch.
    const { height } = link.element().getBoundingClientRect()
    const button = page.getByRole('button', { name: 'Account: Jo Doe' }).element()
    expect(height).toBe(button.getBoundingClientRect().height)
    expect(parseFloat(getComputedStyle(link.element(), '::after').height)).toBeGreaterThanOrEqual(
      44,
    )
  })

  it('puts a Clubs… button after the club and season, keeping the club name', async () => {
    await render(ShellHeaderHarness, { switcher: true })

    await expect.element(page.getByRole('button', { name: 'Clubs…', exact: true })).toBeVisible()
    const text = page.getByRole('banner').element().textContent!.replace(/\s+/g, ' ')
    expect(text).toContain('Club A · 2025/26 Clubs…')
  })

  it('keeps the save actions at the right end of one row at 1440px', async () => {
    await page.viewport(1440, 800)
    await render(ShellHeaderHarness, { undo: true })

    const nav = page.getByRole('navigation', { name: 'Screens' }).element().getBoundingClientRect()
    const advance = page.getByRole('button', { name: 'Advance Season' }).element()
    const end = advance.parentElement!.getBoundingClientRect()
    expect(end.top).toBeLessThan(nav.bottom)
    expect(Math.round(end.right)).toBe(1440 - 16)
  })

  it('gives the save actions a row of their own on a phone, at its right end', async () => {
    await page.viewport(390, 844)
    // No undo: the end is short enough to fit beside the club, and still drops.
    await render(ShellHeaderHarness)

    const club = page.getByText('Club A', { exact: true }).element().getBoundingClientRect()
    const nav = page.getByRole('navigation', { name: 'Screens' }).element().getBoundingClientRect()
    const end = document.querySelector('[data-slot="shell-header-end"]')!.getBoundingClientRect()
    expect(end.top).toBeGreaterThan(club.bottom)
    expect(nav.top).toBeGreaterThan(end.bottom)
    expect(Math.round(end.left)).toBe(16)
    expect(Math.round(end.right)).toBe(390 - 16)
  })

  it('marks the current screen with an underline alone', async () => {
    await render(ShellHeaderHarness)

    const current = page.getByRole('link', { name: 'Depth chart' }).element()
    expect(getComputedStyle(current).textDecorationLine).toBe('underline')
    expect(getComputedStyle(current).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })

  it('gives the nav its own row on a phone, scrolling inside it', async () => {
    await page.viewport(375, 700)
    await render(ShellHeaderHarness)

    const nav = page.getByRole('navigation', { name: 'Screens' }).element()
    const club = page.getByText('Club A', { exact: true }).element()
    expect(nav.getBoundingClientRect().top).toBeGreaterThan(club.getBoundingClientRect().bottom)
    expect(getComputedStyle(nav).overflowX).toBe('auto')
  })

  it('never scrolls the page sideways on a phone, even with the undo label', async () => {
    await page.viewport(375, 700)
    await render(ShellHeaderHarness, { undo: true })

    await expect.element(page.getByText(/^Undo Advance Season/)).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  })

  it('gives every link and button a 44px tall target on a phone', async () => {
    await page.viewport(375, 700)
    await render(ShellHeaderHarness, { undo: true })

    const link = page.getByRole('link', { name: 'Squad' }).element()
    expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    for (const button of document.querySelectorAll('header button')) {
      expect(parseFloat(getComputedStyle(button, '::after').height)).toBeGreaterThanOrEqual(44)
      // Drawn at 28px, as Figma's phone header is: the target is the ::after.
      expect(button.getBoundingClientRect().height).toBe(28)
    }
  })

  it('draws a bottom border in dark, to keep the band apart from the page', async () => {
    document.documentElement.dataset.theme = 'dark'
    await render(ShellHeaderHarness)

    expect(getComputedStyle(page.getByRole('banner').element()).borderBottomWidth).toBe('1px')
  })

  it('draws with nothing in it', async () => {
    await render(ShellHeaderHarness, { bare: true })

    await expect.element(page.getByRole('banner')).toBeInTheDocument()
  })
})
