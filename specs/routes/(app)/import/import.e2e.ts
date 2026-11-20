import { expect, test, type Page } from '@playwright/test'

const FILE = [
  'name,positions,current_ability_stars,current_ability_scale,potential_floor,potential_ceiling,age',
  'Marc Guéhi,DC;DCL,3.5,first_team,3.5,4,24',
  'Bukayo Saka,AMR;MR,4,first_team,4,5,23',
  'Broken Row,DC,9,first_team,3,4,30',
].join('\n')

/** Setup, which lands on `/import`, then the file picked. */
async function pickFile(page: Page) {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Journeyman').check()
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page).toHaveURL(/\/import$/)
  await page.getByLabel('Squad file').setInputFiles({
    name: 'squad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(FILE),
  })
  await expect(page.getByRole('listbox', { name: 'Rows in the file' })).toBeVisible()
}

// Import → review → commit (ADR 0014 §8): the commit waits on the save and
// lands on the squad with the notice; re-importing the same file changes nothing.
test('an imported squad lands on the squad screen, and survives a reload', async ({ page }) => {
  await pickFile(page)

  const options = page.getByRole('option')
  await expect(options).toHaveText([
    /Marc Guéhi\s*add/,
    /Bukayo Saka\s*add/,
    /Broken Row\s*! won’t import/,
  ])
  // The list is one Tab stop: walk it by keyboard.
  await page.getByRole('listbox').focus()
  await page.keyboard.press('End')
  await expect(page.getByRole('heading', { level: 3 })).toContainText('Broken Row')
  await expect(page.getByText('Won’t be imported until fixed:')).toBeVisible()

  await page.getByRole('button', { name: 'Import', exact: true }).click()

  await expect(page).toHaveURL(/\/squad$/)
  await expect(page.getByRole('status')).toHaveText(
    /Imported: 0 updated, 2 added, 0 unchanged, 1 not imported: Broken Row\./,
  )
  await expect(page.getByRole('row').filter({ hasText: 'Bukayo Saka' })).toContainText('23')
  await expect(page.getByText('Saving…')).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Marc Guéhi', exact: true })).toBeVisible()

  // The same file again proposes no changes.
  await page.getByRole('link', { name: 'Import', exact: true }).click()
  await page.getByLabel('Squad file').setInputFiles({
    name: 'squad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(FILE),
  })
  await expect(page.getByRole('option')).toHaveText([/unchanged/, /unchanged/, /won’t import/])
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
})

// Leaving an uncommitted review asks first (ADR 0014 §2).
test('leaving an uncommitted review asks to discard it', async ({ page }) => {
  await pickFile(page)

  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Discard this import?' })
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Keep reviewing' }).click()
  await expect(page).toHaveURL(/\/import$/)

  await page.getByRole('link', { name: 'Squad', exact: true }).click()
  await confirm.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL(/\/squad$/)
  await expect(page.getByText('No players yet.')).toBeVisible()
})
