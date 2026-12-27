import { describe, expect, it, vi } from 'vite-plus/test'
import { created, onLocal } from '../testing/activeSaveFixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { scriptedStore } from '../testing/scripted-store'
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'

describe('createSave', () => {
  it('stores the save and loads it', async () => {
    const { save, bundle } = await created()

    expect(save.status).toBe('ready')
    expect(save.current).toMatchObject({ revision: 0, document: { save: { id: bundle.save.id } } })
    expect(save.activeClub?.name).toBe('Test United')
  })

  it('passes on what the store refuses', async () => {
    const { save } = onLocal()
    const bundle = newSave()

    const result = await save.createSave({ ...bundle, save: { ...bundle.save, manager_name: '' } })

    expect(result).toMatchObject({ ok: false, reason: 'invalid' })
    expect(save.status).toBe('empty')
  })

  it('takes the same save sent again as the one already stored', async () => {
    const { save, bundle } = await created()

    await expect(save.createSave(bundle)).resolves.toEqual({ ok: true })
  })

  it('reports a conflict when the save already exists', async () => {
    const store = scriptedStore()
    vi.mocked(store.createSave).mockImplementation(async (_, batch_id) => ({
      outcome: 'conflict',
      batch_id,
      revision: 3,
      rows: [],
    }))
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: null }),
    })

    await expect(save.createSave(newSave())).resolves.toEqual({ ok: false, reason: 'conflict' })
  })

  it('reports a storage failure by its kind', async () => {
    const store = scriptedStore()
    vi.mocked(store.createSave).mockRejectedValue(new StorageError('full', 'full'))
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: null }),
    })

    await expect(save.createSave(newSave())).resolves.toEqual({ ok: false, reason: 'full' })
  })

  it('lets a bug through', async () => {
    const store = scriptedStore()
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: null }),
    })

    await expect(save.createSave(newSave())).rejects.toThrow('not scripted')
  })

  it.each([
    ['unavailable', 'unavailable'],
    ['outdated', 'outdated'],
  ] as const)('reports %s when storage never opened', async (kind, reason) => {
    const save = createActiveSave({ select: () => Promise.reject(new StorageError(kind, kind)) })

    await expect(save.createSave(newSave())).resolves.toEqual({ ok: false, reason })
  })
})
