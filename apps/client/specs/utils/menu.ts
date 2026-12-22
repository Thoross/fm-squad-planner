import { page } from 'vite-plus/test/browser'
import { expect } from 'vite-plus/test'

/** The open menu lies within the screen, with every item 44px tall or more. */
export function expectMenuFitsPhone() {
  const menu = page.getByRole('menu').element()
  const { left, right, top, bottom } = menu.getBoundingClientRect()
  expect(Math.min(left, top)).toBeGreaterThanOrEqual(0)
  expect(right).toBeLessThanOrEqual(window.innerWidth)
  expect(bottom).toBeLessThanOrEqual(window.innerHeight)
  expect(menu.scrollWidth).toBe(menu.clientWidth)
  for (const item of menu.querySelectorAll('[role^="menuitem"]')) {
    expect(item.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
  }
  return menu
}
