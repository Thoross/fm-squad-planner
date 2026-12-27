import { id, player } from '#specs/fixtures/utils.ts'
import { StorageError, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { describe, it, expect, vi } from 'vite-plus/test'
import { created, onScripted } from '../testing/activeSaveFixtures'
import { appliedFor } from '../testing/scripted-store'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'

describe('importBatch', () => {
  /** A batch adding one player to `bundle`'s club. */
  const adding = (bundle: SaveBundle) => ({
    batch_id: id(),
    writes: [
      {
        op: 'create' as const,
        entity: 'player' as const,
        row: player(bundle.clubs[0].id, 'Imported'),
      },
    ],
  })

  async function withHeldChange() {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    store.sent[0].reject(new StorageError('unavailable', 'down'))
    await save.settled()
    return { save, store, bundle }
  }

  it('stores the batch, waiting on it, and reloads the save', async () => {
    const { save, bundle } = await created()
    const batch = adding(bundle)

    await expect(save.importBatch(batch)).resolves.toEqual({ outcome: 'applied' })

    expect(save.current?.document.players.map((p) => p.name)).toContain('Imported')
    expect(save.current?.revision).toBe(1)
  })

  it('lands queued writes first, refuses edits while it waits, and is never optimistic', async () => {
    const { save, store, bundle } = await onScripted()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id, 'Queued') }])
    const batch = adding(bundle)

    const importing = save.importBatch(batch)
    await flushPromises()
    expect(store.sent).toHaveLength(1)
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 1))
    await flushPromises()
    await flushPromises()

    expect(store.sent[1].batch).toBe(batch)
    expect(save.saving).toBe('saving')
    expect(save.current?.document.players.map((p) => p.name)).not.toContain('Imported')
    expect(
      save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }]),
    ).toEqual({ ok: false, reason: 'reloading' })

    store.sent[1].resolve(appliedFor(batch, 2))
    await expect(importing).resolves.toEqual({ outcome: 'applied' })
    expect(save.saving).toBe('idle')
    expect(store.loadSave).toHaveBeenCalledTimes(2)
  })

  it('resends a held change before the import', async () => {
    const { save, store, bundle } = await withHeldChange()

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    store.sent[1].resolve(appliedFor(store.sent[1].batch, 1))
    await flushPromises()
    await flushPromises()
    store.sent[2].resolve(appliedFor(store.sent[2].batch, 2))

    await expect(importing).resolves.toEqual({ outcome: 'applied' })
    expect(store.sent[1].batch).toBe(store.sent[0].batch)
  })

  it('is unavailable while a held change still can’t be stored', async () => {
    const { save, store, bundle } = await withHeldChange()

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    store.sent[1].reject(new StorageError('unavailable', 'still down'))

    await expect(importing).resolves.toEqual({ outcome: 'unavailable' })
    expect(store.sent).toHaveLength(2)
  })

  it('passes on the account’s reason for refusing', async () => {
    const { save, store, bundle } = await onScripted()

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    store.sent[0].reject(new StorageError('rate_limited', '', { reason: 'batch_store' }))

    await expect(importing).resolves.toMatchObject({
      outcome: 'rate_limited',
      refusal: { title: 'You’ve made too many changes today' },
    })
  })

  it('reports a storage failure by its kind, keeping the save, so the same batch can be retried', async () => {
    const { save, store, bundle } = await onScripted()
    const batch = adding(bundle)

    const first = save.importBatch(batch)
    await flushPromises()
    store.sent[0].reject(new StorageError('unavailable', 'down'))
    await expect(first).resolves.toEqual({ outcome: 'unavailable' })
    expect(save.reloading).toBe(false)
    expect(save.saving).toBe('idle')

    const second = save.importBatch(batch)
    await flushPromises()
    store.sent[1].resolve(appliedFor(batch, 1))
    await expect(second).resolves.toEqual({ outcome: 'applied' })
    expect(store.sent[1].batch).toBe(batch)
  })

  it('shows the outdated overlay when the save is newer than the code', async () => {
    const { save, store, bundle } = await onScripted()

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    store.sent[0].reject(new StorageError('outdated', 'newer'))

    await expect(importing).resolves.toEqual({ outcome: 'outdated' })
    expect(save.status).toBe('outdated')
  })

  it('lets a bug through', async () => {
    const { save, store, bundle } = await onScripted()

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    store.sent[0].reject(new Error('bug'))

    await expect(importing).rejects.toThrow('bug')
    expect(save.reloading).toBe(false)
  })

  it('passes on what the store refuses, reloading nothing', async () => {
    const { save, store, bundle } = await onScripted()
    const rejections = [{ entity: 'player', id: null, label: null, rule: 'shape', message: 'no' }]

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    store.sent[0].resolve({ outcome: 'invalid', batch_id: 'b', rejections } as never)

    await expect(importing).resolves.toEqual({ outcome: 'invalid', rejections })
    expect(store.loadSave).toHaveBeenCalledTimes(1)
  })

  it('reloads on a conflict and names what changed elsewhere', async () => {
    const { save, store, bundle } = await onScripted()
    const rows = [{ reason: 'gone' as const, entity: 'player' as const, id: bundle.players[0].id }]

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    store.sent[0].resolve({ outcome: 'conflict', batch_id: 'b', revision: 3, rows })

    await expect(importing).resolves.toEqual({ outcome: 'conflict', rows })
    expect(store.loadSave).toHaveBeenCalledTimes(2)
  })

  it('needs a loaded save', async () => {
    await expect(createActiveSave().importBatch({ batch_id: 'b', writes: [] })).rejects.toThrow(
      'no save is loaded',
    )
  })

  it('sends nothing when landing an earlier change finds the save gone', async () => {
    const { save, store, bundle } = await withHeldChange()
    vi.mocked(store.loadSave).mockRejectedValue(new StorageError('unavailable', 'gone'))
    vi.mocked(store.listSaves).mockResolvedValue([])

    const importing = save.importBatch(adding(bundle))
    await flushPromises()
    const { batch_id } = store.sent[1].batch
    store.sent[1].resolve({ outcome: 'conflict', batch_id, revision: 0, rows: [] })

    await expect(importing).resolves.toEqual({ outcome: 'unavailable' })
    expect(store.sent).toHaveLength(2)
  })
})
