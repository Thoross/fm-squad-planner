// Switching account saves (ADR 0031 §5), and what `/saves` lists.
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'
import { inAccount } from '../testing/accountFixtures'
import { gone, holds, named, rowOf, stamped } from '../testing/holds'
import { appliedFor, scriptedStore } from '../testing/scripted-store'
import { newSave } from '#specs/fixtures/newSave.ts'

const offline = () => new StorageError('unavailable', 'offline')

async function twoSaves() {
  const first = named('First career')
  const road = named('Road to Europe')
  const account = await inAccount([first, road])
  const rename = () =>
    account.save.edit([{ op: 'update', entity: 'save', row: { ...first.save, name: 'Renamed' } }])
  return { ...account, first, road, rename, openId: () => account.save.current?.document.save.id }
}

describe('opening another save', () => {
  it('stores the open one’s changes, loads the other, then marks it active', async () => {
    const { save, store, road, rename, openId } = await twoSaves()
    rename()
    vi.mocked(store.loadSave).mockClear()

    const opened = save.openSave(road.save.id)
    await flushPromises()
    expect(store.loadSave).not.toHaveBeenCalled()
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 8))

    expect(await opened).toEqual({ outcome: 'opened' })
    expect(openId()).toBe(road.save.id)
    const [loadedAt] = vi.mocked(store.loadSave).mock.invocationCallOrder
    const [markedAt] = vi.mocked(store.setActiveSave).mock.invocationCallOrder
    expect(loadedAt).toBeLessThan(markedAt)
    expect(store.setActiveSave).toHaveBeenCalledWith(road.save.id)
  })

  it('opens it even when marking it active fails', async () => {
    const { save, store, road, openId } = await twoSaves()
    vi.mocked(store.setActiveSave).mockRejectedValue(offline())

    expect(await save.openSave(road.save.id)).toEqual({ outcome: 'opened' })
    expect(openId()).toBe(road.save.id)
  })

  it('is refused while the open one’s changes can’t be stored', async () => {
    const { save, store, road, rename, openId, first } = await twoSaves()
    vi.mocked(store.applyBatch).mockRejectedValue(offline())
    rename()

    expect(await save.openSave(road.save.id)).toEqual({ outcome: 'unsaved' })
    expect(openId()).toBe(first.save.id)
    // Sent once as it was made, and once more as the switch tried to land it.
    expect(store.applyBatch).toHaveBeenCalledTimes(2)
  })

  it('discards them when asked, and never sends them again', async () => {
    const { save, store, road, rename, openId } = await twoSaves()
    vi.mocked(store.applyBatch).mockRejectedValue(offline())
    rename()
    await vi.waitFor(() => expect(save.saving).toBe('held'))

    expect(await save.openSave(road.save.id, { discard: true })).toEqual({ outcome: 'opened' })
    save.retry()

    expect(openId()).toBe(road.save.id)
    expect(save.saving).toBe('idle')
    expect(store.applyBatch).toHaveBeenCalledTimes(1)
  })

  it('keeps the changes it would discard when the other save won’t load', async () => {
    const { save, store, road, rename } = await twoSaves()
    vi.mocked(store.applyBatch).mockRejectedValue(offline())
    rename()
    await vi.waitFor(() => expect(save.saving).toBe('held'))
    vi.mocked(store.loadSave).mockRejectedValue(offline())

    expect(await save.openSave(road.save.id, { discard: true })).toMatchObject({
      outcome: 'failed',
    })
    save.retry()

    expect(store.applyBatch).toHaveBeenCalledTimes(2)
  })

  it('changes nothing when the load fails', async () => {
    const { save, store, road, first, openId } = await twoSaves()
    vi.mocked(store.loadSave).mockRejectedValue(offline())

    expect(await save.openSave(road.save.id)).toEqual({ outcome: 'failed', refusal: null })

    expect(openId()).toBe(first.save.id)
    expect(store.setActiveSave).not.toHaveBeenCalled()
    expect(save.reloading).toBe(false)
  })

  it('says why when the account gave a reason', async () => {
    const { save, store, road } = await twoSaves()
    vi.mocked(store.loadSave).mockRejectedValue(
      new StorageError('rate_limited', '', { reason: 'read_bytes' }),
    )

    expect(await save.openSave(road.save.id)).toMatchObject({
      outcome: 'failed',
      refusal: { title: 'You’ve opened saves too many times today' },
    })
  })

  it('tells a save deleted on another device from one that won’t load', async () => {
    const { save, store, road } = await twoSaves()
    vi.mocked(store.listSaves).mockClear()
    vi.mocked(store.loadSave).mockRejectedValueOnce(gone()).mockRejectedValueOnce(offline())

    expect(await save.openSave(road.save.id)).toEqual({ outcome: 'deleted' })
    expect(await save.openSave(road.save.id)).toMatchObject({ outcome: 'failed' })
    // The load has said which, so the user waits on no second request.
    expect(store.listSaves).not.toHaveBeenCalled()
  })
})

describe('listing the saves', () => {
  it('lists the account’s, once queued writes have landed', async () => {
    const { save, store, first, road, rename } = await twoSaves()
    rename()
    vi.mocked(store.listSaves).mockClear()

    const listed = save.listSaves()
    await flushPromises()
    expect(store.listSaves).not.toHaveBeenCalled()
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 8))

    expect(await listed).toEqual([rowOf(first), rowOf(road)])
    expect(await save.browserSave()).toBeNull()
  })

  it('lists the browser’s save whatever the account answers', async () => {
    const local = scriptedStore()
    const account = scriptedStore()
    const bundle = stamped(newSave())
    holds(local, [bundle])
    vi.mocked(account.listSaves).mockRejectedValue(offline())
    const save = createActiveSave({
      select: async () => ({ mode: 'local', store: local, saveId: bundle.save.id }),
      account,
    })
    await save.boot()

    expect(await save.browserSave()).toEqual(rowOf(bundle))
    // Deleted in another tab.
    vi.mocked(local.listSaves).mockResolvedValue([])
    expect(await save.browserSave()).toBeNull()
    await expect(save.listSaves()).rejects.toMatchObject({ kind: 'unavailable' })
  })
})

describe('two at once', () => {
  it('never reopens the old save on a check answered after the switch', async () => {
    const { save, store, road, openId } = await twoSaves()
    let answer!: (current: boolean) => void
    vi.mocked(store.isCurrent).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const checked = save.checkCurrent()

    await save.openSave(road.save.id)
    answer(false)
    await checked

    expect(openId()).toBe(road.save.id)
  })

  it('opens the save asked for last, and stores what was changed in between', async () => {
    const { save, store, first, road, openId } = await twoSaves()
    let stored!: () => void
    vi.mocked(store.checkCapacity).mockReturnValue(new Promise((resolve) => (stored = resolve)))

    const created = save.createSave(newSave())
    await flushPromises()
    const opened = save.openSave(road.save.id)
    await flushPromises()
    expect(store.loadSave).not.toHaveBeenCalledWith(road.save.id)
    expect(openId()).toBe(first.save.id)
    stored()

    expect(await created).toEqual({ ok: true })
    expect(await opened).toEqual({ outcome: 'opened' })
    expect(openId()).toBe(road.save.id)
  })

  it('carries on after one that throws', async () => {
    const { save, store, road } = await twoSaves()
    vi.mocked(store.checkCapacity).mockRejectedValue(new Error('a bug'))
    await expect(save.createSave(newSave())).rejects.toThrow('a bug')

    expect(await save.openSave(road.save.id)).toEqual({ outcome: 'opened' })
  })
})
