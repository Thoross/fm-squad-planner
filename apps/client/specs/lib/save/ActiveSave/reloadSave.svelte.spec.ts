import { StorageError, type LoadedSave, type SaveSummary } from '@thoross/fm-squad-planner-shared'
import { describe, it, expect, vi } from 'vite-plus/test'
import { onScripted, stamped } from '../testing/activeSaveFixtures'
import { flushPromises } from '#specs/utils/flushPromises.ts'
import { player } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

describe('a reload', () => {
  const summary = (saveId: string): SaveSummary => ({
    id: saveId,
    name: 'M',
    manager_name: 'M',
    save_type: 'single_club',
    game_label: 'FM26',
    edited_at: '2026-12-21T12:00:00.000Z',
    club_name: null,
    season_label: null,
    is_active: true,
  })

  /** Edit, then answer the batch with a conflict, so the queue reloads. */
  async function conflicted(
    load: (saveId: string) => Promise<LoadedSave>,
    listed: () => Promise<SaveSummary[]> = () => Promise.reject(new Error('not listed')),
    seen: (saveId: string) => void = () => {},
  ) {
    const scripted = await onScripted()
    const { save, store, bundle } = scripted
    seen(bundle.save.id)
    vi.mocked(store.loadSave).mockImplementation(load)
    vi.mocked(store.listSaves).mockImplementation(listed)
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    const { batch } = store.sent[0]
    store.sent[0].resolve({ outcome: 'conflict', batch_id: batch.batch_id, revision: 4, rows: [] })
    await flushPromises()
    return scripted
  }

  it('refuses edits and focus checks until the stored save is back', async () => {
    let answer!: (loaded: LoadedSave) => void
    const { save, store, bundle } = await conflicted(
      () => new Promise((resolve) => (answer = resolve)),
    )
    expect(save.reloading).toBe(true)

    const result = save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    await save.checkCurrent()

    expect(result).toEqual({ ok: false, reason: 'reloading' })
    expect(store.isCurrent).not.toHaveBeenCalled()
    answer({ revision: 4, document: bundle })
    await save.settled()
    expect(save.reloading).toBe(false)
    expect(save.current?.revision).toBe(4)
    expect(store.sent).toHaveLength(1)
  })

  it('shows the outdated overlay when the stored save is newer than the code', async () => {
    const { save } = await conflicted(() => Promise.reject(new StorageError('outdated', 'newer')))
    await save.settled()

    expect(save.status).toBe('outdated')
  })

  it('goes to setup when another tab deleted the save', async () => {
    const { save } = await conflicted(
      () => Promise.reject(new StorageError('unavailable', 'gone')),
      () => Promise.resolve([]),
    )
    await save.settled()

    expect(save.status).toBe('empty')
    expect(save.current).toBeNull()
  })

  it('opens the save another tab replaced it with', async () => {
    const replacement = stamped(newSave())
    const { save, bundle } = await conflicted(
      (saveId) =>
        saveId === replacement.save.id
          ? Promise.resolve({ revision: 0, document: replacement })
          : Promise.reject(new StorageError('unavailable', 'gone')),
      () => Promise.resolve([summary(replacement.save.id)]),
    )
    await save.settled()

    expect(save.status).toBe('ready')
    expect(save.current?.document.save.id).toBe(replacement.save.id)
    expect(save.current?.document.save.id).not.toBe(bundle.save.id)
  })

  it.each([
    ['the saves cannot be listed', 'list'],
    ['the save is still there', 'same'],
    ['the other save will not load either', 'other'],
  ] as const)('keeps the copy when %s', async (_case, kind) => {
    let savedId = ''
    const { save, bundle } = await conflicted(
      () => Promise.reject(new StorageError('unavailable', 'down')),
      () =>
        kind === 'list'
          ? Promise.reject(new StorageError('unavailable', 'down'))
          : Promise.resolve([summary(kind === 'same' ? savedId : crypto.randomUUID())]),
      (id) => (savedId = id),
    )
    await save.settled()

    expect(save.status).toBe('ready')
    expect(save.current?.document.save.id).toBe(bundle.save.id)
    expect(save.reloading).toBe(false)
  })
})
