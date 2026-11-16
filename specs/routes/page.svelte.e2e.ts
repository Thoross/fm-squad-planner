import { expect, test } from '@playwright/test'

// Loads the production build in a real browser. The placeholder home page is
// the only route until the app shell lands (ticket 11).
test('the built app serves the home page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('FM Squad Planner')
})
