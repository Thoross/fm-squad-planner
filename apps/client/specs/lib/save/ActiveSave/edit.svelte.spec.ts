import { describe, it, expect } from 'vite-plus/test'
import { created, onLocal, onScripted } from '../testing/activeSaveFixtures'
import { player } from '#specs/fixtures/utils.ts'
import { getTabs } from './utils'
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { appliedFor } from '../testing/scripted-store'
import { flushPromises } from '#specs/utils/flushPromises.ts'

describe('edit', () => {
  it('needs a loaded save', () => {
    const { save } = onLocal()

    expect(() => save.edit([])).toThrow('no save is loaded')
  })

  it('applies at once, then stores the change', async () => {
    const { save, bundle, name } = await created()
    const added = player(bundle.clubs[0].id, 'Optimistic')

    expect(save.edit([{ op: 'create', entity: 'player', row: added }])).toEqual({ ok: true })
    expect(save.current?.document.players.map((p) => p.name)).toContain('Optimistic')

    await save.settled()
    expect(save.saving).toBe('idle')
    expect(save.current?.revision).toBe(1)
    expect(save.current?.document.players.find((p) => p.id === added.id)?.version).toBe(1)

    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.current?.document.players.map((p) => p.name)).toContain('Optimistic')
  })

  it('refuses an invalid action and changes nothing', async () => {
    const { save, bundle } = await created()
    const before = $state.snapshot(save.current)

    const result = save.edit([
      { op: 'update', entity: 'player', row: { ...bundle.players[0], age: 3 } },
    ])

    expect(result.ok).toBe(false)
    expect($state.snapshot(save.current)).toEqual(before)
  })

  it('reloads after a conflict and says the change was not saved', async () => {
    const { tabA, tabB, bundle } = await getTabs()
    await Promise.all([tabA.boot(), tabB.boot()])
    const target = $state.snapshot(tabA.current?.document.players[0])

    tabA.edit([{ op: 'update', entity: 'player', row: { ...target!, name: 'From A' } }])
    await tabA.settled()
    tabB.edit([{ op: 'update', entity: 'player', row: { ...target!, name: 'From B' } }])
    await tabB.settled()

    expect(tabB.notSaved).toBe('conflict')
    expect(tabB.current?.document.players.find((p) => p.id === bundle.players[0].id)?.name).toBe(
      'From A',
    )

    tabB.dismissNotSaved()
    expect(tabB.notSaved).toBeNull()
  })

  it('clears the not-saved notice on the next edit', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    store.sent[0].reject(new StorageError('full', 'full'))
    await save.settled()
    expect(save.notSaved).toBe('full')

    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    expect(save.notSaved).toBeNull()
  })

  it('holds after unavailable and resends on retry', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    expect(save.saving).toBe('saving')

    store.sent[0].reject(new StorageError('unavailable', 'down'))
    await save.settled()
    expect(save.saving).toBe('held')

    save.retry()
    store.sent[1].resolve(appliedFor(store.sent[1].batch, 1))
    await flushPromises()
    await save.settled()
    expect(save.saving).toBe('idle')
    expect(store.sent[1].batch).toBe(store.sent[0].batch)
  })

  it('shows the outdated overlay when a write meets a newer save', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    store.sent[0].reject(new StorageError('outdated', 'newer'))
    await save.settled()

    expect(save.status).toBe('outdated')
  })

  it('reloads quietly when the store moved on underneath', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])

    store.sent[0].resolve(appliedFor(store.sent[0].batch, 7))
    await flushPromises()
    await save.settled()

    expect(store.loadSave).toHaveBeenCalledTimes(2)
    expect(save.notSaved).toBeNull()
  })

  it('stamps nothing for a row deleted while its create was in flight', async () => {
    const { save, store, bundle } = await onScripted()
    const added = player(bundle.clubs[0].id, 'Short Lived')
    save.edit([{ op: 'create', entity: 'player', row: added }])
    save.edit([{ op: 'delete', entity: 'player', id: added.id }])

    store.sent[0].resolve(appliedFor(store.sent[0].batch, 1))
    await flushPromises()

    expect(save.current?.document.players.some((p) => p.id === added.id)).toBe(false)
    expect(store.sent[1].batch.writes).toEqual([
      { op: 'delete', entity: 'player', id: added.id, version: 1 },
    ])
  })

  it('does nothing on retry or settle before a save is loaded', async () => {
    const { save } = onLocal()

    save.retry()

    await expect(save.settled()).resolves.toBeUndefined()
  })
})
