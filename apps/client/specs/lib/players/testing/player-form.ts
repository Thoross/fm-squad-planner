import { expect } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import { named } from './named.ts'

/**
 * How the form lays out its player column and registration panel: side by
 * side or stacked. Either way, nothing in the player column may reach into
 * the panel, which is see-through and would show it underneath.
 */
export function formColumns(): 'side by side' | 'stacked' {
  const column = page.getByTestId('player-column').element()
  const panel = page.getByTestId('registration-panel').element().getBoundingClientRect()
  const sideBySide = panel.top < column.getBoundingClientRect().bottom
  for (const element of column.querySelectorAll('*')) {
    const box = element.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) {
      continue
    }
    const under = sideBySide ? box.right > panel.left : box.bottom > panel.top
    expect(under, `${element.outerHTML.slice(0, 80)} reaches into the panel`).toBe(false)
  }
  return sideBySide ? 'side by side' : 'stacked'
}

export async function fillRatings() {
  await userEvent.click(named('slider', 'Current ability'))
  await userEvent.keyboard('3')
  await userEvent.click(named('slider', 'Potential'))
  await userEvent.keyboard('4')
}

export async function expectEmptyNameFocused() {
  const name = named('textbox', 'Name')
  await expect.element(name).toHaveFocus()
  await expect.element(name).toHaveValue('')
}
