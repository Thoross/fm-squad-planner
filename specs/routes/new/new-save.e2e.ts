import { expect, test } from '@playwright/test'

test('a first visit opens setup', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up your save')
})

// First run in local mode (ADR 0009 §7, §8): setup at /new, the shell names
// the save, and a reload opens the same save without touching the network.
test('a new save survives a reload with no network call', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/new$/)

  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Journeyman').check()
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()

  await expect(page).toHaveURL(/\/squad$/)
  await expect(page.getByRole('banner')).toContainText('Leyton Orient · 2025/26')
  await expect(page.getByText('No players yet.')).toBeVisible()

  const offOrigin: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== new URL(page.url()).origin) {
      offOrigin.push(request.url())
    }
  })
  await page.reload()

  await expect(page).toHaveURL(/\/squad$/)
  await expect(page.getByRole('banner')).toContainText('Leyton Orient · 2025/26')
  expect(offOrigin).toEqual([])
})
