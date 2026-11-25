import { expect, test, type Page } from '@playwright/test'

// Advance Season and its undo in local mode (ADR 0004, ADR 0020 §6): new
// save → add a player → assign a slot → Advance Season → undo. Advancing is one
// confirmation and the player is a year older; a second advance would replace
// the undo, and says so. The labelled undo survives a reload; undoing names
// what it removes, puts the season back, counts the age back and is gone for
// good. The depth chart is never touched by either.

/** Wait for the write to land: reloading mid-write would load the save from before it. */
async function reload(page: Page) {
  await expect(page.getByText('Saving…')).toBeHidden()
  await page.reload()
}

test('a season advanced is undone, and the undo survives a reload until used', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByLabel('Build it by hand').check()
  await page.getByRole('combobox', { name: 'Formation' }).fill('4-2-3-1')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()

  await page.getByRole('button', { name: 'Add a player…' }).click()
  await page.keyboard.type('Marc Guéhi')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('spinbutton', { name: 'Age' })).toBeFocused()
  await page.keyboard.type('24')
  // As in the add-player journey: nation, current ability, potential, a position.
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
  await expect(page.getByRole('dialog')).toBeHidden()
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
  const undo = page.getByRole('button', { name: 'Undo Advance Season: Leyton Orient, 2026/27' })
  await expect(undo).toBeVisible()

  await page.getByRole('button', { name: 'Advance Season', exact: true }).click()
  await expect(advance).toContainText('This replaces the undo for Leyton Orient → 2026/27')
  await advance.getByRole('button', { name: 'Cancel' }).click()
  await expect(advance).toBeHidden()

  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(row).toContainText('25')

  await reload(page)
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

  await reload(page)
  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)
  await expect(slot).toBeVisible()
  await expect(undo).toBeHidden()
  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await expect(row).toContainText('24')
})
