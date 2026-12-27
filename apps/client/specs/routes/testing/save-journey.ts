import { expect, type Page } from '@playwright/test'

type SaveSetup = {
  journeyman?: boolean
  handBuilt?: { formation?: string }
}

/** Fill and submit the setup form using the journeys' usual manager and club. */
export async function submitNewSave(page: Page, { journeyman, handBuilt }: SaveSetup = {}) {
  await page.getByLabel('Manager name').fill('Pep Ferguson')
  if (journeyman) {
    await page.getByLabel('Journeyman').check()
  }
  await page.getByLabel('Club name').fill('Leyton Orient')
  if (handBuilt) {
    await page.getByLabel('Build it by hand').check()
    if (handBuilt.formation) {
      await page.getByRole('combobox', { name: 'Formation' }).fill(handBuilt.formation)
      await page.keyboard.press('Enter')
    }
  }
  await page.getByRole('button', { name: handBuilt ? 'Create save' : 'Continue to import' }).click()
}

export async function startOnImport(page: Page) {
  await page.goto('/')
  await submitNewSave(page, { journeyman: true })
  await expect(page).toHaveURL(/\/import$/)
}

export async function openSaveMenuItem(page: Page, name: string | RegExp) {
  await page.getByRole('button', { name: 'Save menu' }).click()
  await page.getByRole('menuitem', { name }).click()
}

/** Wait for the write to land so the reload includes it. */
export async function reloadAfterSave(page: Page) {
  await expect(page.getByText('Saving…')).toBeHidden()
  await page.reload()
}
