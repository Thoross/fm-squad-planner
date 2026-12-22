import { expect, type Page } from '@playwright/test'

/** Select Create in the Add a player dialog by typing a new name. */
export async function createPlayerFromSearch(page: Page, name: string) {
  // Keys typed before the dialog takes focus land on the button that opened it.
  await expect(page.getByRole('combobox', { name: 'Find or add a player' })).toBeFocused()
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
}

/** Add a three-star centre-back for journeys that need a player in the squad. */
export async function addCentreBack(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add a player…' }).click()
  await createPlayerFromSearch(page, name)
  await page.getByRole('slider', { name: 'Current ability' }).focus()
  await page.keyboard.type('3')
  await page.getByRole('slider', { name: 'Potential', exact: true }).focus()
  await page.keyboard.type('4')
  await page.getByRole('gridcell', { name: 'DC, Centre-Back' }).focus()
  await page.keyboard.press('Shift+Space')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
}

/** Starting at Age, tab through the centre-back's details and save with Enter. */
export async function saveCentreBackByTabbing(page: Page) {
  await expect(page.getByRole('spinbutton', { name: 'Age', exact: true })).toBeFocused()
  const keyboard = page.keyboard
  await keyboard.type('24')
  await keyboard.press('Tab')
  await keyboard.type('england')
  await keyboard.press('Enter')
  await keyboard.press('Tab') // The nation's ×
  await keyboard.press('Tab')
  await keyboard.type('3')
  await keyboard.press('Tab') // Youth scale
  await keyboard.press('Tab')
  await keyboard.type('4')
  await keyboard.press('Tab') // + Add a ceiling
  await keyboard.press('Tab')
  await keyboard.type('dc')
  await keyboard.press('Shift+Space')
  await keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
}
