import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
import { advanceDefaults, advanceSeason } from '#lib/season/advance.ts'
import { describe, it, expect } from 'vite-plus/test'
import { created, onLocal, onScripted } from '../testing/activeSaveFixtures'
import { undoAdvance } from '#lib/season/undo.ts'
import { id } from '#specs/fixtures/utils.ts'

describe('Advance Season and its undo', () => {
  /** The created save's one club, advanced with its defaults. */
  async function advance(save: ActiveSave) {
    const doc = await save.settledDocument()
    const batch = advanceSeason(doc, advanceDefaults(doc, doc.clubs[0].id))
    expect(save.commit(batch)).toEqual({ ok: true })
    return batch
  }

  it('applies the advance at once, then stores it with its snapshot', async () => {
    const { save, name } = await created()

    const batch = await advance(save)

    expect(save.activeSeason?.label).toBe('2027/28')
    expect(save.current?.document.players.map((p) => p.age)).toEqual([25, 25])
    await save.settled()
    expect(save.snapshot).toEqual(batch.snapshot)
    expect(save.undoLabel).toBe('Test United, 2027/28')

    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.snapshot).toEqual(batch.snapshot)
    expect(reopened.undoLabel).toBe('Test United, 2027/28')
  })

  it('undoes it, dropping the snapshot for good', async () => {
    const { save, name } = await created()
    await advance(save)
    await save.settled()

    const doc = await save.settledDocument()
    expect(save.commit(undoAdvance(doc, save.snapshot!))).toEqual({ ok: true })
    expect(save.activeSeason?.label).toBe('2026/27')
    await save.settled()

    expect(save.snapshot).toBeNull()
    expect(save.undoLabel).toBeNull()
    expect(save.current?.document.players.map((p) => p.age)).toEqual([24, 24])
    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.snapshot).toBeNull()
    expect(reopened.current?.document.seasons.map((s) => s.label)).toEqual(['2026/27'])
  })

  it('drops the undo when an edit deletes the season it created', async () => {
    const { save, name } = await created()
    const batch = await advance(save)
    await save.settled()

    save.edit([{ op: 'delete', entity: 'season', id: batch.snapshot!.created_season_id }])
    await save.settled()

    expect(save.snapshot).toBeNull()
    const reopened = onLocal(name).save
    await reopened.boot()
    expect(reopened.snapshot).toBeNull()
  })

  it('offers the undo only on its own club', async () => {
    const { save } = await created()
    await advance(save)
    await save.settled()

    save.current!.document.save.active_club_id = id()

    expect(save.undoLabel).toBeNull()
  })

  it('refuses a batch the validators refuse, and changes nothing', async () => {
    const { save } = await created()
    const doc = await save.settledDocument()
    const before = $state.snapshot(save.current)

    const overlapping = advanceSeason(doc, {
      ...advanceDefaults(doc, doc.clubs[0].id),
      start_date: '2027-01-01',
    })

    expect(save.commit(overlapping)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(save.commit({ ...overlapping, writes: [] })).toMatchObject({
      ok: false,
      reason: 'invalid',
    })
    expect($state.snapshot(save.current)).toEqual(before)
  })

  it('refuses a batch while the save is reloading', async () => {
    const { save } = await created()
    const doc = await save.settledDocument()
    save.reloading = true

    const batch = advanceSeason(doc, advanceDefaults(doc, doc.clubs[0].id))

    expect(save.commit(batch)).toEqual({ ok: false, reason: 'reloading' })
  })

  it('needs a loaded save', async () => {
    const { save } = onLocal()

    expect(() => save.commit({ batch_id: id(), writes: [] })).toThrow('no save is loaded')
    await expect(save.settledDocument()).rejects.toThrow('no save is loaded')
  })

  it('reads no undo where the store cannot say', async () => {
    const { save, store } = await onScripted()

    expect(store.getSnapshot).toHaveBeenCalled()
    expect(save.snapshot).toBeNull()
  })
})
