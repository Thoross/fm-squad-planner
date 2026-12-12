// Importing a save, over the one active save, itself over a scripted
// store, so an import goes through the real replace.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { goto } from '$app/navigation'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { SAVE_FILE_FORMAT, exportSave } from '#lib/save/save-file.ts'
import ImportSave from '#lib/save/ImportSave.svelte'
import { newSave } from '#specs/fixtures/newSave.ts'

import { shared } from '#specs/utils/mocks.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('#specs/utils/mocks.ts')).mockActiveSave(importOriginal, undefined, {
    storage: null,
  }),
)
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

const { store, bundle: held } = shared

const NOW = new Date(2026, 10, 18)
const picker = () => page.getByLabelText('Import a save')
const confirm = () => page.getByRole('alertdialog')
const refused = () => page.getByText('This file can’t be imported:')

async function upload(text: string) {
  await userEvent.upload(picker(), new File([text], 'save.fmsp.json', { type: 'application/json' }))
}

beforeEach(async () => {
  await activeSave.boot()
  vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'deleted' })
  vi.mocked(store.createSave).mockImplementation((_doc, batchId) =>
    Promise.resolve({ outcome: 'applied', batch_id: batchId, revision: 0, versions: [] }),
  )
})

afterEach(() => {
  vi.mocked(goto).mockClear()
  vi.mocked(store.deleteSave).mockReset()
  vi.mocked(store.createSave).mockReset()
  activeSave.replaceFailed = null
  // A failed replace leaves no save: put the held one back for the next test.
  if (activeSave.current === null) {
    activeSave.current = { revision: 0, document: structuredClone(held) }
    activeSave.status = 'ready'
  }
})

describe('import', () => {
  it('refuses a file that is not a save, asking nothing', async () => {
    await render(ImportSave)

    await upload('not json')

    await expect.element(refused()).toBeVisible()
    await expect.element(page.getByText('This file isn’t an FM Squad Planner save.')).toBeVisible()
    expect(confirm().query()).toBeNull()
  })

  it('asks for a reload when the file is newer than the code', async () => {
    await render(ImportSave)

    await upload(JSON.stringify({ format: SAVE_FILE_FORMAT, schema_version: 99, save: {} }))

    await expect.element(page.getByText(/newer version of FM Squad Planner/)).toBeVisible()
  })

  it('refuses an invalid save whole, listing why', async () => {
    const broken = newSave()
    broken.players[0].name = ''
    await render(ImportSave)

    await upload(exportSave(broken, NOW).contents)

    await expect.element(refused()).toBeVisible()
    expect(page.getByRole('listitem').elements()).toHaveLength(1)
    expect(confirm().query()).toBeNull()
  })

  it('does nothing when no file was picked', async () => {
    await render(ImportSave)

    picker()
      .element()
      .dispatchEvent(new Event('change', { bubbles: true }))

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(confirm().query()).toBeNull()
    expect(refused().query()).toBeNull()
  })

  it('confirms, then replaces the save with the file’s, under fresh ids', async () => {
    const incoming = newSave()
    await render(ImportSave)

    await upload('not json')
    await upload(exportSave(incoming, NOW).contents)
    await expect.element(confirm()).toBeVisible()
    expect(refused().query()).toBeNull()
    expect(store.deleteSave).not.toHaveBeenCalled()
    await page.getByRole('button', { name: 'Import and replace' }).click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    expect(store.deleteSave).toHaveBeenCalledWith(held.save.id, 0)
    const created = vi.mocked(store.createSave).mock.calls[0][0]
    expect(created.save.manager_name).toBe(incoming.save.manager_name)
    expect(created.save.id).not.toBe(incoming.save.id)
  })

  it.each([
    [
      'changed in another tab',
      { outcome: 'conflict', revision: 2 } as const,
      'Your save was changed in another tab, so nothing was replaced. Try again.',
    ],
    ['refused by storage', null, 'Your save couldn’t be replaced. Try again.'],
  ])('says so when the save was %s', async (_, answer, words) => {
    if (answer === null) {
      vi.mocked(store.deleteSave).mockRejectedValue(new StorageError('full', 'full'))
    } else {
      vi.mocked(store.deleteSave).mockResolvedValue(answer)
    }
    await render(ImportSave)

    await upload(exportSave(newSave(), NOW).contents)
    await page.getByRole('button', { name: 'Import and replace' }).click()

    await expect.element(confirm().getByRole('alert')).toHaveTextContent(words)
    expect(goto).not.toHaveBeenCalled()
  })

  it('leaves the explaining to setup when the old save was deleted but the new one not stored', async () => {
    vi.mocked(store.createSave).mockRejectedValue(new StorageError('full', 'full'))
    await render(ImportSave)

    await upload(exportSave(newSave(), NOW).contents)
    await page.getByRole('button', { name: 'Import and replace' }).click()

    await vi.waitFor(() => expect(activeSave.replaceFailed).toBe('full'))
    await expect.element(confirm()).not.toBeInTheDocument()
    expect(page.getByText('Try again', { exact: false }).query()).toBeNull()
    expect(goto).not.toHaveBeenCalled()
  })

  it('restores from a button in setup, confirming the replace', async () => {
    const { container } = await render(ImportSave, { restore: true })

    const file = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const choose = vi.spyOn(file, 'click').mockImplementation(() => {})
    await page.getByRole('button', { name: 'Restore from a file…' }).click()
    expect(choose).toHaveBeenCalledOnce()
    const input = page.elementLocator(file)
    await userEvent.upload(input, new File([exportSave(newSave(), NOW).contents], 'save.json'))
    await page.getByRole('button', { name: 'Replace and restore' }).click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    expect(store.deleteSave).toHaveBeenCalledWith(held.save.id, 0)
  })
})

describe('import with no save held', () => {
  afterEach(() => vi.mocked(store.loadSave).mockClear())

  it('creates the save without asking, and opens it', async () => {
    activeSave.current = null
    activeSave.status = 'empty'
    await render(ImportSave)

    await upload(exportSave(newSave(), NOW).contents)

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    expect(confirm().query()).toBeNull()
    expect(store.deleteSave).not.toHaveBeenCalled()
    expect(store.createSave).toHaveBeenCalledOnce()
    expect(activeSave.status).toBe('ready')
  })

  it('says so when the save could not be stored', async () => {
    const loaded = activeSave.current
    activeSave.current = null
    activeSave.status = 'empty'
    vi.mocked(store.createSave).mockRejectedValue(new StorageError('full', 'full'))
    await render(ImportSave)

    await upload(exportSave(newSave(), NOW).contents)

    await expect
      .element(page.getByText('The imported save couldn’t be stored. Try again.'))
      .toBeVisible()
    expect(goto).not.toHaveBeenCalled()
    activeSave.current = loaded
    activeSave.status = 'ready'
  })
})
