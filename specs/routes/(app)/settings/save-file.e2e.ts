import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

// JSON save export and import (ADR 0017): a save exported from settings comes
// back through the one import path as a new save with fresh ids, after local
// mode's replace confirm (ADR 0009 §10), and survives a reload.

async function exportSave(page: Page) {
  await page.getByRole('button', { name: 'Save menu' }).click()
  await page.getByRole('menuitem', { name: 'Save settings' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export save' }).click()
  const download = await downloading
  const path = await download.path()
  return { download, path, file: JSON.parse(await readFile(path, 'utf8')) }
}

test('an exported save imports back as a new save', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByLabel('Build it by hand').check()
  await page.getByRole('combobox', { name: 'Formation' }).fill('4-2-3-1')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page.getByRole('tab', { name: '4-2-3-1' })).toBeVisible()

  const exported = await exportSave(page)
  expect(exported.download.suggestedFilename()).toMatch(
    /^Pep Ferguson — FM26 — \d{4}-\d\d-\d\d\.fmsp\.json$/,
  )
  expect(exported.file).toMatchObject({ format: 'fmsp-save', schema_version: 1 })

  await page.getByLabel('Import a save').setInputFiles(exported.path)
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('Pep Ferguson’s save at Leyton Orient')
  await confirm.getByRole('button', { name: 'Import and replace' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)
  await page.reload()
  await expect(page.getByRole('tab', { name: '4-2-3-1' })).toHaveAttribute('aria-selected', 'true')

  const reexported = await exportSave(page)
  expect(reexported.file.save.save.manager_name).toBe('Pep Ferguson')
  expect(reexported.file.save.save.id).not.toBe(exported.file.save.save.id)
})

test('a file that is not a save is refused, and the save is kept', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await page.getByRole('button', { name: 'Save menu' }).click()
  await page.getByRole('menuitem', { name: 'Save settings' }).click()

  await page.getByLabel('Import a save').setInputFiles({
    name: 'notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello": "world"}'),
  })

  await expect(page.getByText('This file isn’t an FM Squad Planner save.')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)
})

// Setup offers the import too, as Restore from a file…, so a save moves to a browser that has none.
test('a save exported in one browser imports into another from setup', async ({
  page,
  browser,
}) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page).toHaveURL(/\/import$/)
  const exported = await exportSave(page)

  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('/')
  await expect(other).toHaveURL(/\/new$/)
  const chooser = other.waitForEvent('filechooser')
  await other.getByRole('button', { name: 'Restore from a file…' }).click()
  await (await chooser).setFiles(exported.path)

  await expect(other).toHaveURL(/\/$/)
  await expect(other.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)
  await expect(other.getByRole('alertdialog')).toHaveCount(0)
  await context.close()
})
