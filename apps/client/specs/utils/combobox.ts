import { expect } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'

export async function expectListUnclipped(name: string, minHeight: number) {
  await userEvent.click(page.getByRole('combobox', { name, exact: true }))
  const list = page.getByRole('listbox', { name, exact: true }).element()
  await expect.poll(() => list.getBoundingClientRect().height).toBeGreaterThan(minHeight)
  // The list can open below the fold.
  list.scrollIntoView({ block: 'nearest' })
  const { left, width, bottom } = list.getBoundingClientRect()
  const atFoot = document.elementFromPoint(left + width / 2, bottom - 4)
  expect(list.contains(atFoot)).toBe(true)
}
