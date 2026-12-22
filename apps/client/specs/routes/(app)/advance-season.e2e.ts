import { expect, test } from '@playwright/test'
import { createPlayerFromSearch, saveCentreBackByTabbing } from '../testing/player-journey.ts'
import { reloadAfterSave, submitNewSave } from '../testing/save-journey.ts'

// Advance Season and its undo in local mode (ADR 0004, ADR 0020 §6): new
// save → add a player → assign a slot → Advance Season → undo. Advancing is one
// confirmation and the player is a year older; a second advance would replace
// the undo, and says so. The labelled undo survives a reload; undoing names
// what it removes, puts the season back, counts the age back and is gone for
// good. The depth chart is never touched by either.

test('a season advanced is undone, and the undo survives a reload until used', async ({ page }) => {
  await page.goto('/')
  await submitNewSave(page, { handBuilt: { formation: '4-2-3-1' } })
  await expect(page).toHaveURL(/\/$/)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  // The empty depth chart has an Add a player… button too; leaving closes its dialog.
  await expect(page).toHaveURL(/\/squad$/)

  await page.getByRole('button', { name: 'Add a player…' }).click()
  await createPlayerFromSearch(page, 'Marc Guéhi')
  await saveCentreBackByTabbing(page)
  const row = page.getByRole('row').filter({ hasText: 'Marc Guéhi' })
  await expect(row).toContainText('24')

  await page.getByRole('link', { name: 'Depth chart' }).click()
  await page
    .getByRole('group', { name: 'Depth chart' })
    .getByRole('button', { name: /^GK / })
    .click()
  await page.getByRole('button', { name: 'Show the whole squad' }).click()
  await page.getByRole('button', { name: 'Add as #1, Marc Guéhi at GK' }).click()
  const slot = page
    .getByRole('group', { name: 'Depth chart' })
    .getByRole('button', { name: /^GK .*Marc Guéhi/ })
  await expect(slot).toBeVisible()

  await page.getByRole('button', { name: 'Advance Season', exact: true }).click()
  const advance = page.getByRole('dialog', { name: 'Advance Season' })
  await expect(advance.getByLabel('Season', { exact: true })).toHaveValue('2026/27')
  await advance.getByRole('button', { name: 'Advance Season' }).click()
  await expect(advance).toBeHidden()

  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2026\/27/)
  await expect(slot).toBeVisible()
  const undo = page.getByRole('button', { name: 'Undo Advance Season: 2026/27' })
  await expect(undo).toBeVisible()

  await page.getByRole('button', { name: 'Advance Season', exact: true }).click()
  await expect(advance).toContainText('This replaces the undo for Leyton Orient → 2026/27')
  await advance.getByRole('button', { name: 'Cancel' }).click()
  await expect(advance).toBeHidden()

  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(row).toContainText('25')

  await reloadAfterSave(page)
  await expect(undo).toBeVisible()

  await undo.click()
  const confirm = page.getByRole('alertdialog', { name: 'Undo Advance Season?' })
  await expect(confirm).toContainText('This removes 2026/27.')
  await expect(confirm).toContainText('Leyton Orient goes back to 2025/26')
  await confirm.getByRole('button', { name: 'Undo', exact: true }).click()

  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)
  await expect(row).toContainText('24')
  await expect(undo).toBeHidden()
  await page.getByRole('link', { name: 'Depth chart' }).click()
  await expect(slot).toBeVisible()

  await reloadAfterSave(page)
  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)
  await expect(slot).toBeVisible()
  await expect(undo).toBeHidden()
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(row).toContainText('24')
})
