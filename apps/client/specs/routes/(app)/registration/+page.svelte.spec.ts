import { page } from 'vite-plus/test/browser'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Page from '../../../../src/routes/(app)/registration/+page.svelte'
import { settleWrites, shared } from '#specs/utils/mocks.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const { mockActiveSave } = await import('#specs/utils/mocks.ts')
  const { registrationSave } = await import('../../../lib/registration/testing/club')
  return mockActiveSave(importOriginal, registrationSave())
})

beforeEach(() => activeSave.boot())
afterEach(() => settleWrites(activeSave, shared.store))

it('is the Registration screen: the season picker, the limits, who counts and the squad', async () => {
  await render(Page)

  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Registration')
  await expect.element(page.getByRole('combobox', { name: 'Season' })).toHaveValue('2027/28')
  for (const name of ['Registration limits', 'Who counts', 'Registered squad']) {
    await expect.element(page.getByRole('heading', { level: 2, name })).toBeVisible()
  }
  await expect.element(page.getByRole('heading', { level: 3, name: 'Exempt (2)' })).toBeVisible()
})
