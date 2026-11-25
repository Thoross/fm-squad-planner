import { expect, test } from '@playwright/test'

test('a first visit opens setup', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up your save')
})

// First run in local mode (ADR 0009 §7, §8): setup at /new, the shell names
// the save, and a reload opens the same save without touching the network. A
// squad imported from FM, the default, starts at the import (ADR 0019 §6).
test('a new save survives a reload with no network call', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/new$/)

  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Journeyman').check()
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()

  await expect(page).toHaveURL(/\/import$/)
  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)

  const offOrigin: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== new URL(page.url()).origin) {
      offOrigin.push(request.url())
    }
  })
  await page.reload()

  await expect(page).toHaveURL(/\/import$/)
  await expect(page.getByRole('banner')).toContainText(/Leyton Orient\W+2025\/26/)
  expect(offOrigin).toEqual([])
})

// A squad built by hand starts on the depth chart with its preset formation,
// written with the save (ADR 0019 §6), and the formation survives a reload.
test('a hand-built squad starts on the depth chart with its preset', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByLabel('Build it by hand').check()
  await page.getByRole('combobox', { name: 'Formation' }).fill('4-2-3-1')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Start planning' }).click()

  await expect(page).toHaveURL(/\/$/)
  const tab = page.getByRole('tab', { name: '4-2-3-1' })
  await expect(tab).toHaveAttribute('aria-selected', 'true')

  await page.reload()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
})
