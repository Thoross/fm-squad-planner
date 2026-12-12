import { expect, test, type Page } from '@playwright/test'
import { addCentreBack } from '../../testing/player-journey.ts'
import { reloadAfterSave, startOnImport } from '../../testing/save-journey.ts'

/** Setup, then one player added by keyboard: a centre-back on 3 stars. */
async function withAPlayer(page: Page, name: string) {
  await startOnImport(page)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(page).toHaveURL(/\/squad$/)

  await addCentreBack(page, name)
}

// Editing a player (ADR 0006's edit entry): pick them in the squad list, open
// the editor from their panel, change what FM reports, save, and the change
// survives a reload.
test('an edited player keeps the change after a reload', async ({ page }) => {
  await withAPlayer(page, 'Marc Guéhi')

  await page.getByRole('button', { name: 'Marc Guéhi', exact: true }).click()
  await page.getByRole('button', { name: 'Edit player…' }).click()
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused()
  await page.getByRole('spinbutton', { name: 'Age', exact: true }).fill('25')
  await page.getByRole('combobox', { name: 'Best position' }).click()
  await page.keyboard.type('dc')
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'Notes' }).fill('Captain material')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('row').filter({ hasText: 'Marc Guéhi' })).toContainText('25')

  await reloadAfterSave(page)
  await page.getByRole('button', { name: 'Marc Guéhi', exact: true }).click()
  await page.getByRole('button', { name: 'Edit player…' }).click()
  await expect(page.getByRole('spinbutton', { name: 'Age', exact: true })).toHaveValue('25')
  await expect(page.getByRole('combobox', { name: 'Best position' })).toHaveValue('DC')
  await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Captain material')
})

// Deleting is its own act behind a confirm, and stays deleted after a reload.
test('a deleted player is gone after a reload', async ({ page }) => {
  await withAPlayer(page, 'Leaving Soon')

  await page.getByRole('button', { name: 'Leaving Soon', exact: true }).click()
  await page.getByRole('button', { name: 'Delete…' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Delete Leaving Soon?' })
  await expect(confirm).toContainText('Leaving Soon is in no depth slots.')
  await confirm.getByRole('button', { name: 'Delete player' }).click()

  await expect(confirm).toBeHidden()
  await expect(page.getByText('No players yet', { exact: true })).toBeVisible()
  await reloadAfterSave(page)
  await expect(page.getByText('No players yet', { exact: true })).toBeVisible()
})
