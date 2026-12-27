// Deleting the open save (ADR 0031 §2): its queue stops, a batch in flight is
// waited for, and the next save opens in place.
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it, vi } from 'vite-plus/test'
import { flushPromises } from '#specs/utils/flushPromises.ts'
import { inAccount } from '../testing/accountFixtures'
import { named, rowOf } from '../testing/holds'
import { appliedFor } from '../testing/scripted-store'

const offline = () => new StorageError('unavailable', 'offline')

async function opened(...others: string[]) {
  const first = named('First career')
  const account = await inAccount([first, ...others.map(named)])
  const { save, store } = account
  const edit = (name: string) =>
    save.edit([{ op: 'update', entity: 'save', row: { ...save.current!.document.save, name } }])
  return { ...account, first, edit, remove: () => save.deleteOpenSave(first.save.id), store }
}

describe('deleting the open save', () => {
  it('deletes it at its revision, then opens the next without leaving the screen', async () => {
    const { save, store, first, remove } = await opened('Road to Europe')
    const removed = remove()
    // It takes its turn first.
    await Promise.resolve()
    expect(save.reloading).toBe(true)

    expect(await removed).toEqual({ outcome: 'deleted' })

    expect(store.deleteSave).toHaveBeenCalledWith(first.save.id, 7)
    expect(save.current?.document.save.name).toBe('Road to Europe')
    expect([save.status, save.reloading]).toEqual(['ready', false])
  })

  it('never leaves ready while the next save opens', async () => {
    const { save, store, remove } = await opened('Road to Europe')
    const seen = new Set<string>()
    const listed = vi.mocked(store.listSaves).getMockImplementation()!
    vi.mocked(store.listSaves).mockImplementation(async () => {
      seen.add(save.status)
      return listed()
    })

    await remove()

    expect([...seen]).toEqual(['ready'])
  })

  it('goes to setup when it was the only one', async () => {
    const { save, remove } = await opened()

    expect(await remove()).toEqual({ outcome: 'deleted' })

    expect([save.status, save.current]).toEqual(['empty', null])
  })

  it('offers Retry when the next save can’t be reached', async () => {
    const { save, store, remove } = await opened('Road to Europe')
    vi.mocked(store.listSaves).mockRejectedValue(offline())

    expect(await remove()).toEqual({ outcome: 'deleted' })

    expect([save.status, save.cantReach, save.current]).toEqual(['checking', true, null])
  })

  it('waits for the batch in flight, and drops what was queued behind it', async () => {
    const { store, first, edit, remove } = await opened()
    edit('One')
    edit('Two')
    const removed = remove()
    await flushPromises()
    expect(store.deleteSave).not.toHaveBeenCalled()

    store.sent[0].resolve(appliedFor(store.sent[0].batch, 8))

    expect(await removed).toEqual({ outcome: 'deleted' })
    expect(store.deleteSave).toHaveBeenCalledWith(first.save.id, 8)
    expect(store.sent).toHaveLength(1)
  })

  it.each([offline(), new Error('a bug')])(
    'changes nothing when it can’t be confirmed (%s), and the queue carries on',
    async (error) => {
      const { save, store, edit, remove } = await opened()
      vi.mocked(store.deleteSave).mockRejectedValue(error)
      edit('One')
      edit('Two')
      const removed = remove()
      store.sent[0].resolve(appliedFor(store.sent[0].batch, 8))

      expect(await removed).toEqual({ outcome: 'unconfirmed', refusal: null })

      expect(save.current?.document.save.name).toBe('Two')
      expect(store.sent).toHaveLength(2)
    },
  )

  it('holds a retry back while it is deleting', async () => {
    const { save, store, edit, remove } = await opened()
    edit('One')
    store.sent[0].reject(offline())
    await vi.waitFor(() => expect(save.saving).toBe('held'))
    let answer!: (error: unknown) => void
    vi.mocked(store.deleteSave).mockReturnValue(new Promise((_, reject) => (answer = reject)))

    const removed = remove()
    await flushPromises()
    save.retry()
    expect(store.sent).toHaveLength(1)
    answer(offline())
    await removed
    save.retry()

    expect(store.sent).toHaveLength(2)
  })

  it('reloads a save that changed elsewhere, and deletes nothing', async () => {
    const { save, store, first, remove } = await opened()
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'conflict', revision: 9 })
    vi.mocked(store.loadSave).mockResolvedValue({ revision: 9, document: first })

    expect(await remove()).toEqual({ outcome: 'changed' })

    expect(save.current?.revision).toBe(9)
    expect(save.notSaved).toBeNull()
  })

  it('says a change was lost when that reload dropped one', async () => {
    const { save, store, edit, remove } = await opened()
    edit('One')
    store.sent[0].reject(offline())
    await vi.waitFor(() => expect(save.saving).toBe('held'))
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'conflict', revision: 9 })

    expect(await remove()).toEqual({ outcome: 'changed' })

    expect(save.notSaved).toBe('conflict')
    expect(save.saving).toBe('idle')
  })

  it('asks again when the batch in flight was refused and the save reloaded', async () => {
    const { store, edit, remove } = await opened()
    edit('One')
    const removed = remove()
    const { batch } = store.sent[0]
    store.sent[0].resolve({ outcome: 'conflict', batch_id: batch.batch_id, revision: 9, rows: [] })

    expect(await removed).toEqual({ outcome: 'changed' })
    expect(store.deleteSave).not.toHaveBeenCalled()
  })

  it('never deletes the save that opened in place of one deleted elsewhere', async () => {
    const { save, store, first, edit, remove } = await opened('Road to Europe')
    const road = save.account.listSaves().then((rows) => rows[1])
    vi.mocked(store.listSaves).mockResolvedValue([await road])
    const loadSave = vi.mocked(store.loadSave).getMockImplementation()!
    vi.mocked(store.loadSave).mockImplementation((id) =>
      id === first.save.id ? Promise.reject(offline()) : loadSave(id),
    )
    edit('One')
    const removed = remove()
    const { batch } = store.sent[0]
    store.sent[0].resolve({ outcome: 'conflict', batch_id: batch.batch_id, revision: 0, rows: [] })

    expect(await removed).toEqual({ outcome: 'deleted' })
    expect(await remove()).toEqual({ outcome: 'deleted' })
    expect(store.deleteSave).not.toHaveBeenCalled()
    expect(save.current?.document.save.name).toBe('Road to Europe')
  })

  it('counts a save that conflicts, then is gone, as deleted', async () => {
    const { save, store, remove } = await opened()
    const road = named('Road to Europe')
    vi.mocked(store.deleteSave).mockResolvedValue({ outcome: 'conflict', revision: 9 })
    vi.mocked(store.listSaves).mockResolvedValue([rowOf(road)])
    vi.mocked(store.loadSave)
      .mockRejectedValueOnce(offline())
      .mockResolvedValue({ revision: 1, document: road })

    expect(await remove()).toEqual({ outcome: 'deleted' })
    expect(save.current?.document.save.name).toBe('Road to Europe')
  })
})
