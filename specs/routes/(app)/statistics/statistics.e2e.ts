import { expect, test } from '@playwright/test'

// The statistics describe the squad the user built (ADR 0018), on a screen a
// keyboard user reaches from the header without a pointer.
test('a keyboard user reaches the squad statistics', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  await page.getByLabel('Journeyman').check()
  await page.getByLabel('Club name').fill('Leyton Orient')
  await page.getByRole('button', { name: 'Start planning' }).click()
  await expect(page).toHaveURL(/\/import$/)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()

  await page.getByRole('button', { name: 'Add a player…' }).click()
  await page.keyboard.type('Marc Guéhi')
  await page.keyboard.press('Enter')
  await page.getByRole('slider', { name: 'Current ability' }).focus()
  await page.keyboard.type('3')
  await page.getByRole('slider', { name: 'Potential', exact: true }).focus()
  await page.keyboard.type('4')
  await page.getByRole('gridcell', { name: 'DC, Centre-Back' }).focus()
  await page.keyboard.press('Shift+Space')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()

  // From the top of the page, Tab to the header's Statistics link and follow it.
  const link = page.getByRole('navigation', { name: 'Screens' }).getByRole('link', {
    name: 'Statistics',
  })
  await page.locator('body').focus()
  for (
    let presses = 0;
    presses < 20 && !(await link.evaluate((a) => a === document.activeElement));
    presses++
  ) {
    await page.keyboard.press('Tab')
  }
  await expect(link).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(page).toHaveURL(/\/statistics$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Squad statistics')
  const summary = page.getByRole('region', { name: 'Summary' })
  await expect(summary).toContainText('At the club 1')
  await expect(page.getByRole('img', { name: 'avg 3.0 · 1 player' })).toBeVisible()
  const coverage = page.getByRole('region', { name: 'Position coverage' })
  // Covering one first-team player; no best position, so natural to none.
  await expect(coverage.getByRole('row', { name: /Centre-Back/ })).toContainText(
    '1 first team (0 natural), 0 youth (0 natural)',
  )
})
