// The save-file section in save settings over the one active save: export,
// and the import field (its behaviour is ImportSave's spec).
import { page } from 'vite-plus/test/browser'
import { beforeEach, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { downloadFile } from '#lib/save/download.ts'
import { SAVE_FILE_FORMAT } from '#lib/save/save-file.ts'
import SaveFileSettings from '#lib/save/SaveFileSettings.svelte'

import { shared } from '#specs/utils/mocks.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('#specs/utils/mocks.ts')).mockActiveSave(importOriginal, undefined, {
    storage: null,
  }),
)
vi.mock('#lib/save/download.ts', () => ({ downloadFile: vi.fn() }))
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

const { bundle: held } = shared

beforeEach(() => activeSave.boot())

it('downloads the save as a file', async () => {
  await render(SaveFileSettings)

  await page.getByRole('button', { name: 'Export save' }).click()

  const file = vi.mocked(downloadFile).mock.calls[0][0]
  expect(file.name).toMatch(/^Test Manager — FM26 — \d{4}-\d\d-\d\d\.fmsp\.json$/)
  expect(JSON.parse(file.contents)).toMatchObject({
    format: SAVE_FILE_FORMAT,
    save: { save: { id: held.save.id } },
  })
})

it('offers to import a save', async () => {
  await render(SaveFileSettings)

  await expect.element(page.getByLabelText('Import a save')).toBeVisible()
})
