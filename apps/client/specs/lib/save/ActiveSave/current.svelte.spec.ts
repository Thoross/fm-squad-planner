import { describe, it, expect, vi } from 'vite-plus/test'
import { scriptedStore } from '../testing/scripted-store'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { created, onLocal, onScripted } from '../testing/activeSaveFixtures'
import { player } from '#specs/fixtures/utils.ts'
import { StorageError } from '@thoross/fm-squad-planner-shared'

describe('checkCurrent', () => {
  it('asks nothing before a save is ready', async () => {
    const store = scriptedStore()
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: null }),
    })
    await save.boot()

    await save.checkCurrent()

    expect(store.isCurrent).not.toHaveBeenCalled()
  })

  it('keeps a current save', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.isCurrent).mockResolvedValue(true)

    await save.checkCurrent()

    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })

  it('reloads a save another tab changed', async () => {
    const { bundle, name } = await created()
    const tabA = onLocal(name).save
    const tabB = onLocal(name).save
    await Promise.all([tabA.boot(), tabB.boot()])

    tabA.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id, 'Elsewhere') }])
    await tabA.settled()
    await tabB.checkCurrent()

    expect(tabB.current?.document.players.map((p) => p.name)).toContain('Elsewhere')
  })

  it('leaves the queue to converge when writes are queued', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    await save.checkCurrent()

    expect(store.isCurrent).not.toHaveBeenCalled()
  })

  it('proves nothing when the check fails', async () => {
    const { save, store } = await onScripted()
    vi.mocked(store.isCurrent).mockRejectedValue(new StorageError('unavailable', 'down'))

    await save.checkCurrent()

    expect(save.status).toBe('ready')
    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })

  it("doesn't reload over an edit made while it asked", async () => {
    const { save, store, bundle } = await onScripted()
    let answer!: (current: boolean) => void
    vi.mocked(store.isCurrent).mockReturnValue(new Promise((resolve) => (answer = resolve)))

    const checking = save.checkCurrent()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    answer(false)
    await checking

    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })
})
