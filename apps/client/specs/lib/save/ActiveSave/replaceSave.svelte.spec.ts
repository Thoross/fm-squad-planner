import { newSave } from '#specs/fixtures/newSave.ts'
import { describe, it, expect, vi, afterEach } from 'vite-plus/test'
import { created, getOpened, onLocal, onScripted } from '../testing/activeSaveFixtures'
import { openLocalStore } from '#lib/storage/local.ts'
import { appliedFor } from '../testing/scripted-store'
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { player } from '#specs/fixtures/utils.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'

const opened = getOpened()

afterEach(() => {
  for (const store of opened.splice(0)) {
    store.close()
  }
})

describe('replaceSave', () => {
  it('deletes the one save, then creates and loads the new one', async () => {
    const { save, bundle, name } = await created()
    const replacement = newSave()

    await expect(save.replaceSave(replacement)).resolves.toEqual({ ok: true })

    expect(save.status).toBe('ready')
    expect(save.current?.document.save.id).toBe(replacement.save.id)
    const store = await openLocalStore({ name })
    opened.push(store)
    expect((await store.listSaves()).map((s) => s.id)).toEqual([replacement.save.id])
    await expect(store.loadSave(bundle.save.id)).rejects.toThrow()
  })

  it('waits for queued writes, then deletes at the revision they reached', async () => {
    const { save, store, bundle } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'deleted' })
    vi.mocked(store.createSave).mockResolvedValue({
      outcome: 'applied',
      batch_id: 'b',
      revision: 0,
      versions: [],
    })
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    const replacing = save.replaceSave(newSave())
    await flushPromises()
    expect(store.deleteSave).not.toHaveBeenCalled()
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 1))
    await replacing

    expect(store.deleteSave).toHaveBeenCalledWith(bundle.save.id, 1)
  })

  it('refuses edits until the replacement has been loaded', async () => {
    const { save, store, bundle } = await onScripted()
    const replacement = newSave()
    const deletion = Promise.withResolvers<Awaited<ReturnType<typeof store.deleteSave>>>()
    const loading = Promise.withResolvers<Awaited<ReturnType<typeof store.loadSave>>>()
    vi.mocked(store.deleteSave).mockReturnValue(deletion.promise)
    vi.mocked(store.createSave).mockResolvedValue({
      outcome: 'applied',
      batch_id: 'replacement',
      revision: 0,
      versions: [],
    })
    vi.mocked(store.loadSave).mockReturnValue(loading.promise)
    const edit = () =>
      save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    const replacing = save.replaceSave(replacement)
    await vi.waitFor(() => expect(store.deleteSave).toHaveBeenCalled())
    expect(edit()).toEqual({ ok: false, reason: 'reloading' })

    deletion.resolve({ outcome: 'deleted' })
    await vi.waitFor(() => expect(store.loadSave).toHaveBeenCalledWith(replacement.save.id))
    expect(edit()).toEqual({ ok: false, reason: 'reloading' })

    loading.resolve({ revision: 0, document: replacement })
    await expect(replacing).resolves.toEqual({ ok: true })
    expect(save.current?.document.save.id).toBe(replacement.save.id)
    expect(save.reloading).toBe(false)
    expect(store.sent).toHaveLength(0)
  })

  it('replaces nothing when another tab changed the save first', async () => {
    const { save, store, bundle } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'conflict', revision: 3 })

    await expect(save.replaceSave(newSave())).resolves.toEqual({ ok: false, reason: 'conflict' })

    expect(store.createSave).not.toHaveBeenCalled()
    expect(save.current?.document.save.id).toBe(bundle.save.id)
    expect(save.reloading).toBe(false)
  })

  it('reports a failed delete by its kind and keeps the save', async () => {
    const { save, store, bundle } = await onScripted()
    vi.mocked(store.deleteSave).mockRejectedValue(new StorageError('unavailable', 'down'))

    await expect(save.replaceSave(newSave())).resolves.toEqual({ ok: false, reason: 'unavailable' })

    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })

  it('lets a bug in the delete through', async () => {
    const { save } = await onScripted()

    await expect(save.replaceSave(newSave())).rejects.toThrow('not scripted')
    expect(save.reloading).toBe(false)
  })

  it('goes to setup when the delete went through but the create did not', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'deleted' })
    vi.mocked(store.createSave).mockRejectedValue(new StorageError('full', 'full'))

    await expect(save.replaceSave(newSave())).resolves.toEqual({ ok: false, reason: 'full' })

    expect(save.status).toBe('empty')
    expect(save.current).toBeNull()
    expect(save.replaceFailed).toBe('full')
  })

  it('forgets a failed replace once a save is created', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'deleted' })
    vi.mocked(store.createSave).mockRejectedValueOnce(new StorageError('full', 'full'))
    await save.replaceSave(newSave())
    vi.mocked(store.createSave).mockImplementation((_doc, batchId) =>
      Promise.resolve({ outcome: 'applied', batch_id: batchId, revision: 0, versions: [] }),
    )

    await expect(save.createSave(newSave())).resolves.toEqual({ ok: true })

    expect(save.replaceFailed).toBeNull()
  })

  it('records no failed replace when nothing was deleted', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'conflict', revision: 3 })

    await save.replaceSave(newSave())

    expect(save.replaceFailed).toBeNull()
  })

  it('just creates when no save is loaded', async () => {
    const { save } = onLocal()
    const bundle = newSave()

    await expect(save.replaceSave(bundle)).resolves.toEqual({ ok: true })

    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })
})
