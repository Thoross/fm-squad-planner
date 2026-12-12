import { expect, test } from '@playwright/test'
import { createPlayerFromSearch, saveCentreBackByTabbing } from '../../testing/player-journey.ts'
import { reloadAfterSave, startOnImport } from '../../testing/save-journey.ts'

// Adding a player by keyboard (ADR 0006): setup, then Add player, type the
// name and Create, fill the form, and Enter to save. The player is listed with
// their nation, positions and stars, and is still there after a reload.
test('a player added by keyboard is listed and survives a reload', async ({ page }) => {
  await startOnImport(page)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(page).toHaveURL(/\/squad$/)

  await page.getByRole('button', { name: 'Add a player…' }).click()
  await expect(page.getByRole('combobox', { name: 'Find or add a player' })).toBeFocused()
  await createPlayerFromSearch(page, 'Marc Guéhi')
  await saveCentreBackByTabbing(page)

  const row = page.getByRole('row').filter({ hasText: 'Marc Guéhi' })
  await expect(row).toContainText('24')
  await expect(row.getByRole('img', { name: 'England' })).toBeVisible()
  await expect(row).toContainText('D (C)')

  await reloadAfterSave(page)
  await expect(page.getByRole('row').filter({ hasText: 'Marc Guéhi' })).toContainText('D (C)')
})
