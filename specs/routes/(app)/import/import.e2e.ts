import { expect, test, type Page } from '@playwright/test'

const FILE = [
  'name,positions,current_ability_stars,current_ability_scale,potential_floor,potential_ceiling,age',
  'Marc Guéhi,DC;DCL,3.5,first_team,3.5,4,24',
  'Bukayo Saka,AMR;MR,4,first_team,4,5,23',
  'Broken Row,DC,9,first_team,3,4,30',
].join('\n')

/** Setup, which lands on `/import`. */
async function startOnImport(page: Page) {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Journeyman').check()
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page).toHaveURL(/\/import$/)
}

/** Setup, then the file picked. */
async function pickFile(page: Page) {
  await startOnImport(page)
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

  const rows = page.getByRole('listbox', { name: 'Rows in the file' })
  await expect(rows.getByRole('option')).toHaveText([
    /Marc Guéhi\s*add/,
    /Bukayo Saka\s*add/,
    /Broken Row\s*! won’t import/,
  ])
  // The list is one Tab stop: walk it by keyboard.
  await rows.focus()
  await page.keyboard.press('End')
  await expect(page.getByRole('heading', { level: 3, name: /row \d+ of \d+/ })).toContainText(
    'Broken Row',
  )
  await expect(page.getByText(/^Won’t be imported until fixed/)).toBeVisible()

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
  await page.getByRole('button', { name: 'Save menu' }).click()
  await page.getByRole('menuitem', { name: 'Import' }).click()
  await page.getByLabel('Squad file').setInputFiles({
    name: 'squad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(FILE),
  })
  await expect(rows.getByRole('option')).toHaveText([/unchanged/, /unchanged/, /won’t import/])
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
  await expect(page.getByText('No players yet', { exact: true })).toBeVisible()
})

// The AI path (ADR 0022): copy the prompt, then paste the fenced JSON the AI
// returned; it reviews and commits like a picked file.
test('the copied prompt’s answer, pasted, imports', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startOnImport(page)

  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Prompt copied.' })).toBeVisible()
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  expect(prompt).toContain('# The canonical import format')

  const answer = JSON.stringify(
    [
      {
        name: 'Marc Guéhi',
        positions: ['DC', 'DCL'],
        current_ability_stars: 3.5,
        current_ability_scale: 'first_team',
        potential_floor: 3.5,
        potential_ceiling: 4,
        selected_slot: 'DCL',
      },
    ],
    null,
    2,
  )
  await page.getByLabel('Paste the AI’s answer').fill('```json\n' + answer + '\n```')
  await page.getByRole('button', { name: 'Review pasted JSON' }).click()
  await expect(page.getByRole('option')).toHaveText([/Marc Guéhi\s*add/])
  await page.getByRole('button', { name: 'Import', exact: true }).click()

  await expect(page).toHaveURL(/\/squad$/)
  await expect(page.getByRole('row').filter({ hasText: 'Marc Guéhi' })).toBeVisible()
})
