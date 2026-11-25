import { expect, test } from '@playwright/test'

// Adding a player by keyboard (ADR 0006): setup, then Add player, type the
// name and Create, fill the form, and Enter to save. The player is listed with
// their nation, positions and stars, and is still there after a reload.
test('a player added by keyboard is listed and survives a reload', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Journeyman').check()
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page).toHaveURL(/\/import$/)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(page).toHaveURL(/\/squad$/)

  await page.getByRole('button', { name: 'Add a player…' }).click()
  await expect(page.getByRole('combobox', { name: 'Find or add a player' })).toBeFocused()
  await page.keyboard.type('Marc Guéhi')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('spinbutton', { name: 'Age' })).toBeFocused()

  await page.keyboard.type('24')
  await page.keyboard.press('Tab')
  await page.keyboard.type('england')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab') // the nation's ×
  await page.keyboard.press('Tab') // the Ratings header
  await page.keyboard.press('Tab')
  await page.keyboard.type('3')
  await page.keyboard.press('Tab') // Youth scale
  await page.keyboard.press('Tab')
  await page.keyboard.type('4')
  await page.keyboard.press('Tab') // + Add a ceiling
  await page.keyboard.press('Tab') // the Positions header
  await page.keyboard.press('Tab')
  await page.keyboard.type('dc')
  await page.keyboard.press('Shift+Space')
  await page.keyboard.press('Enter')

  // Enter is Save player, which closes the dialog.
  await expect(page.getByRole('dialog')).toBeHidden()

  const row = page.getByRole('row').filter({ hasText: 'Marc Guéhi' })
  await expect(row).toContainText('24')
  await expect(row.getByRole('img', { name: 'England' })).toBeVisible()
  await expect(row).toContainText('D (C)')

  // Reloading mid-write would load the save from before the change.
  await expect(page.getByText('Saving…')).toBeHidden()
  await page.reload()
  await expect(page.getByRole('row').filter({ hasText: 'Marc Guéhi' })).toContainText('D (C)')
})
