// The theme switch (spec story 172): the OS by default, with a light or dark
// override kept per device and set as `data-theme` on <html>.
import { page } from 'vitest/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import ThemeSwitch from '#lib/design-system/ThemeSwitch.svelte'
import { THEME_KEY } from '#lib/design-system/theme.ts'

const option = (name: string) => page.getByRole('radio', { name, exact: true })
const applied = () => document.documentElement.dataset.theme

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  vi.restoreAllMocks()
})

describe('the theme switch', () => {
  it('follows the system until a theme is picked', async () => {
    render(ThemeSwitch)

    await expect.element(page.getByRole('group', { name: 'Theme' })).toBeVisible()
    await expect.element(option('System')).toBeChecked()
    expect(applied()).toBeUndefined()
  })

  it('applies and keeps a picked theme', async () => {
    render(ThemeSwitch)

    await option('Dark').click()

    expect(applied()).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
  })

  it('keeps the theme when the picked one is pressed again', async () => {
    render(ThemeSwitch)

    await option('Dark').click()
    await option('Dark').click()

    await expect.element(option('Dark')).toBeChecked()
    expect(applied()).toBe('dark')
  })

  it('goes back to the system, forgetting the override', async () => {
    localStorage.setItem(THEME_KEY, 'light')
    document.documentElement.dataset.theme = 'light'
    render(ThemeSwitch)

    await option('System').click()

    expect(applied()).toBeUndefined()
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('shows the theme this device kept', async () => {
    localStorage.setItem(THEME_KEY, 'light')
    render(ThemeSwitch)

    await expect.element(option('Light')).toBeChecked()
  })

  it('treats an unknown stored value as the system', async () => {
    localStorage.setItem(THEME_KEY, 'sepia')
    render(ThemeSwitch)

    await expect.element(option('System')).toBeChecked()
  })

  it('still switches when the browser blocks storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    render(ThemeSwitch)

    await expect.element(option('System')).toBeChecked()
    await option('Dark').click()
    expect(applied()).toBe('dark')
    await option('System').click()
    expect(applied()).toBeUndefined()
  })
})
