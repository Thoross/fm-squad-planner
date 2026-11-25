import { expect, test, type Page } from '@playwright/test'

// Taking over a club in local mode (ADR 0009 §§3, 5, 6, 12, ADR 0019 §6): a
// single-club save takes over from the save menu, behind the confirm that it
// becomes journeyman. The new club starts mid-season, overlapping the old
// club's season under the same label, and lands on the depth chart with its
// preset. The header then has a club switcher; switching back to the old club
// shows it was left, without Advance Season, and it stays editable. Everything
// survives a reload.

/** Wait for the write to land: reloading mid-write would load the save from before it. */
async function reload(page: Page) {
  await expect(page.getByText('Saving…')).toBeHidden()
  await page.reload()
}

test('a single-club save takes over a club, becomes journeyman, and switches back', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByLabel('Build it by hand').check()
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page.getByText('Leyton Orient · 2025/26')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Leyton Orient', exact: true })).toBeHidden()

  await page.getByRole('button', { name: 'Save menu' }).click()
  await page.getByRole('menuitem', { name: 'Take over a new club…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Take over a new club' })
  await dialog.getByRole('button', { name: 'Make it journeyman' }).click()
  await dialog.getByLabel('Club name').fill('Wrexham')
  await dialog.getByLabel('League').fill('League Two')
  await dialog.getByLabel('Took charge').click()
  await page.getByRole('button', { name: /(^|\s)15 July 2025$/ }).click()
  await dialog.getByLabel('Build it by hand').check()
  await dialog.getByRole('button', { name: 'Take over' }).click()
  await expect(dialog).toBeHidden()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('button', { name: 'Wrexham', exact: true })).toBeVisible()
  await expect(page.getByText('· 2025/26')).toBeVisible()
  await expect(page.getByRole('tab', { name: '4-4-2' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Advance Season', exact: true })).toBeVisible()

  await reload(page)
  await page.getByRole('button', { name: 'Wrexham', exact: true }).click()
  await expect(page.getByRole('menuitemradio')).toHaveText(['Wrexham', 'Leyton Orient'])
  await page.getByRole('menuitemradio', { name: 'Leyton Orient' }).click()

  await expect(page.getByRole('button', { name: 'Leyton Orient', exact: true })).toBeVisible()
  await expect(page.getByText('You left Leyton Orient on 15 Jul 2025')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Advance Season', exact: true })).toBeHidden()

  // A past club stays editable.
  await page.getByRole('button', { name: 'Save menu' }).click()
  await page.getByRole('menuitem', { name: 'Save settings' }).click()
  await page.getByRole('textbox', { name: 'League', exact: true }).fill('League One')

  await reload(page)
  await expect(page.getByText('You left Leyton Orient on 15 Jul 2025')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'League', exact: true })).toHaveValue('League One')
})
