import { expect, test } from '@playwright/test'

// The theme follows the OS, and `data-theme` on <html> overrides it. Pure CSS,
// so it can only be seen with the OS preference emulated.
const CREAM = 'rgb(253, 252, 220)'
const NAVY = 'rgb(27, 38, 79)'

test('the theme follows the OS', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await expect(page.locator('body')).toHaveCSS('background-color', CREAM)

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('body')).toHaveCSS('background-color', NAVY)
})

test('data-theme overrides the OS', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  await expect(page.locator('body')).toHaveCSS('background-color', CREAM)

  await page.emulateMedia({ colorScheme: 'light' })
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await expect(page.locator('body')).toHaveCSS('background-color', NAVY)
})
