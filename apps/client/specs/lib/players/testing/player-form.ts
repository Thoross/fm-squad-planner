import { expect } from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'
import { named } from './named.ts'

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
