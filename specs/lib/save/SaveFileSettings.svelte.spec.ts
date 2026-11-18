// The save-file section in save settings over the one active save: export,
// and the import field (its behaviour is ImportSave's spec).
import { page } from 'vitest/browser'
import { beforeEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import { downloadFile } from '#lib/save/download.ts'
import { SAVE_FILE_FORMAT } from '#lib/save/save-file.ts'
import SaveFileSettings from '#lib/save/SaveFileSettings.svelte'

const shared = vi.hoisted(() => ({ held: null as unknown }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ActiveSaveModule>()
  const { scriptedStore } = await import('./testing/scripted-store')
  const { newSave } = await import('../storage/testing/fixtures')
  const store = scriptedStore()
  const bundle = newSave()
  shared.held = bundle
  vi.mocked(store.loadSave).mockResolvedValue({ revision: 0, document: bundle })
  return {
    ...actual,
    activeSave: actual.createActiveSave({
      select: () => Promise.resolve({ mode: 'local' as const, store, saveId: bundle.save.id }),
      storage: null,
    }),
  }
})
vi.mock('#lib/save/download.ts', () => ({ downloadFile: vi.fn() }))
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

const held = shared.held as SaveBundle

beforeEach(() => activeSave.boot())

it('downloads the save as a file', async () => {
  render(SaveFileSettings)

  await page.getByRole('button', { name: 'Export save' }).click()

  const file = vi.mocked(downloadFile).mock.calls[0][0]
  expect(file.name).toMatch(/^Test Manager — FM26 — \d{4}-\d\d-\d\d\.fmsp\.json$/)
  expect(JSON.parse(file.contents)).toMatchObject({
    format: SAVE_FILE_FORMAT,
    save: { save: { id: held.save.id } },
  })
})

it('offers to import a save', async () => {
  render(SaveFileSettings)

  await expect.element(page.getByLabelText('Import a save')).toBeVisible()
})
