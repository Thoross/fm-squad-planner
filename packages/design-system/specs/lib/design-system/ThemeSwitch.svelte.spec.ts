// The theme switch (spec story 172): the OS by default, with a light or dark
// override kept per device and set as `data-theme` on <html>. One button
// cycles the three, its icon swapping in place.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import ThemeSwitch from '#lib/design-system/ThemeSwitch.svelte'
import { THEME_KEY } from '#lib/design-system/theme.ts'

const button = () => page.getByRole('button', { name: /^Theme:/ })
const icon = (theme: string) =>
  page.elementLocator(document.querySelector(`[data-theme-icon="${theme}"]`)!)
const applied = () => document.documentElement.dataset.theme

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  vi.restoreAllMocks()
})

describe('the theme switch', () => {
  it('follows the system until a theme is picked', async () => {
    await render(ThemeSwitch)

    await expect.element(button()).toHaveAccessibleName('Theme: System')
    await expect.element(button()).toHaveAttribute('title', 'Switch to the light theme')
    expect(applied()).toBeUndefined()
  })

  it('shows only the current theme’s icon', async () => {
    await render(ThemeSwitch)

    await expect.element(icon('system')).toHaveAttribute('data-shown', 'true')
    await expect.element(icon('light')).toHaveAttribute('data-shown', 'false')
    await expect.element(icon('dark')).toHaveAttribute('data-shown', 'false')
  })

  it('cycles System, Light, Dark and back, applying and keeping each', async () => {
    await render(ThemeSwitch)

    await button().click()
    await expect.element(button()).toHaveAccessibleName('Theme: Light')
    await expect.element(icon('light')).toHaveAttribute('data-shown', 'true')
    expect(applied()).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')

    await button().click()
    await expect.element(button()).toHaveAccessibleName('Theme: Dark')
    await expect.element(button()).toHaveAttribute('title', 'Switch to the system theme')
    expect(applied()).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')

    await button().click()
    await expect.element(button()).toHaveAccessibleName('Theme: System')
    expect(applied()).toBeUndefined()
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('is a button the keyboard can press', async () => {
    await render(ThemeSwitch)

    button().element().focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(button()).toHaveAccessibleName('Theme: Light')
  })

  it('shows the theme this device kept', async () => {
    localStorage.setItem(THEME_KEY, 'dark')
    await render(ThemeSwitch)

    await expect.element(button()).toHaveAccessibleName('Theme: Dark')
  })

  it('treats an unknown stored value as the system', async () => {
    localStorage.setItem(THEME_KEY, 'sepia')
    await render(ThemeSwitch)

    await expect.element(button()).toHaveAccessibleName('Theme: System')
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
    await render(ThemeSwitch)

    await expect.element(button()).toHaveAccessibleName('Theme: System')
    await button().click()
    expect(applied()).toBe('light')
    await button().click()
    await button().click()
    expect(applied()).toBeUndefined()
  })
})
