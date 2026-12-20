import { expect, test } from '@playwright/test'
import { addCentreBack } from '../../testing/player-journey.ts'
import { startOnImport } from '../../testing/save-journey.ts'

// The statistics describe the squad the user built (ADR 0018), on a screen a
// keyboard user reaches from the header without a pointer.
test('a keyboard user reaches the squad statistics', async ({ page }) => {
  await startOnImport(page)
  await page.getByRole('link', { name: 'Squad', exact: true }).click()

  await addCentreBack(page, 'Marc Guéhi')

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
  // Covering one first-team player, natural there: a centre-back alone has DC as best position.
  await expect(coverage.getByRole('row', { name: /Centre-Back/ })).toContainText(
    '1 first team (1 natural), 0 youth (0 natural)',
  )
})
