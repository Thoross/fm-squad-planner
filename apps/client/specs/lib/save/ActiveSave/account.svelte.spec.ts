// Account mode in the active save (ADR 0009 §§8–9, ADR 0025 §5, ADR 0031):
// booting from the account, and adding a save beside the open one.
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it, vi } from 'vite-plus/test'
import { session } from '#lib/auth/session.svelte.ts'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import type { SelectRequest, Selection } from '#lib/storage/selector.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'
import { inAccount, rename } from '../testing/accountFixtures'
import { holds, named } from '../testing/holds'
import { appliedFor, scriptedStore } from '../testing/scripted-store'

const offline = () => new StorageError('unavailable', 'offline')
const full = () => new StorageError('full', 'full', { reason: 'save_count' })

/** An active save whose account answers its selector with `errors`, one per try. */
function refusing(...errors: unknown[]) {
  const local = scriptedStore()
  const account = scriptedStore()
  const first = named('First career')
  holds(account, [first])
  const select = vi.fn(async ({ checking, localOnly }: SelectRequest): Promise<Selection> => {
    if (localOnly) {
      return { mode: 'local', store: local, saveId: null }
    }
    checking()
    if (errors.length > 0) {
      throw errors.shift()
    }
    return { mode: 'account', store: account, saveId: first.save.id }
  })
  return { save: createActiveSave({ select, account, storage: null }), select, first }
}

describe('booting from the account', () => {
  it('is checking until the save is open', async () => {
    const { save, first } = refusing()

    const booted = save.boot()
    await Promise.resolve()
    expect(save.status).toBe('checking')
    await booted

    expect(save.status).toBe('ready')
    expect(save.mode).toBe('account')
    expect(save.current?.document.save.id).toBe(first.save.id)
  })

  it('goes to setup from an empty account, and the new save is kept there', async () => {
    const { save, store } = await inAccount([])
    expect(save.status).toBe('empty')
    const bundle = newSave()

    expect(await save.createSave(bundle)).toEqual({ ok: true })

    expect(store.setActiveSave).toHaveBeenCalledWith(bundle.save.id)
    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })

  it.each([offline(), new Error('a bug')])(
    'stays checking when it gets no answer (%s), and Retry asks again',
    async (error) => {
      const { save } = refusing(error)

      await save.boot()
      expect([save.status, save.cantReach]).toEqual(['checking', true])
      await save.retryAccount()

      expect([save.status, save.cantReach]).toEqual(['ready', false])
    },
  )

  it('says why when the account gave a reason', async () => {
    const { save } = refusing(new StorageError('rate_limited', '', { reason: 'read_bytes' }))

    await save.boot()

    expect(save.cantReach).toBe(true)
    expect(save.refusal?.title).toBe('You’ve opened saves too many times today')
  })

  it('continues without an account', async () => {
    const { save } = refusing(offline())
    await save.boot()

    await save.continueWithoutAccount()

    expect([save.status, save.mode, save.cantReach]).toEqual(['empty', 'local', false])
  })

  it('goes to local setup when the session ends while it asks', async () => {
    const { save } = refusing(new StorageError('unauthenticated', 'over'))

    await save.boot()

    expect([save.status, save.mode, save.refusal]).toEqual(['empty', 'local', null])
  })

  it('stays in local mode, saying why, when new accounts are full', async () => {
    const { save } = refusing(new StorageError('rate_limited', '', { reason: 'new_account' }))

    await save.boot()

    expect([save.status, save.mode, save.cantReach]).toEqual(['empty', 'local', false])
    expect(save.refusal?.title).toBe('We can’t open any more new accounts today')
  })

  it('is outdated whichever call says the API has moved on', async () => {
    const store = scriptedStore()
    holds(store, [])
    const fetch = vi.spyOn(session, 'fetch').mockResolvedValue(new Response(null, { status: 426 }))
    // Over the real remote store.
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'account', store, saveId: null }),
    })
    await save.boot()

    await expect(save.listSaves()).rejects.toMatchObject({ kind: 'outdated' })

    expect(save.status).toBe('outdated')
    fetch.mockRestore()
  })

  it('is outdated when the API has moved on', async () => {
    const { save } = refusing(new StorageError('outdated', 'old wire'))

    await save.boot()

    expect(save.status).toBe('outdated')
  })
})

describe('adding a save to the account', () => {
  it('keeps the open one, storing its changes first', async () => {
    const first = named('First career')
    const { save, store } = await inAccount([first])
    save.edit([{ op: 'update', entity: 'save', row: { ...first.save, name: 'Renamed' } }])
    const bundle = newSave()

    const created = save.createSave(bundle)
    await flushPromises()
    expect(store.createSave).not.toHaveBeenCalled()
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 8))

    expect(await created).toEqual({ ok: true })
    expect(store.deleteSave).not.toHaveBeenCalled()
    expect(store.checkCapacity).toHaveBeenCalledWith(bundle)
    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })

  it('is refused while the open one has changes that can’t be stored', async () => {
    const first = named('First career')
    const { save, store } = await inAccount([first])
    vi.mocked(store.applyBatch).mockRejectedValue(offline())
    save.edit([{ op: 'update', entity: 'save', row: { ...first.save, name: 'Renamed' } }])

    expect(await save.createSave(newSave())).toEqual({ ok: false, reason: 'unsaved' })
    expect(store.createSave).not.toHaveBeenCalled()
  })

  it('is refused in the account’s words when it is full, and sends nothing', async () => {
    const { save, store } = await inAccount([named('First career')])
    vi.mocked(store.checkCapacity).mockRejectedValue(full())

    expect(await save.createSave(newSave())).toMatchObject({
      ok: false,
      reason: 'full',
      refusal: { title: 'Your account already holds three saves' },
    })
    expect(store.createSave).not.toHaveBeenCalled()
    expect(save.reloading).toBe(false)
  })

  it('leaves the active pointer alone when the save is refused', async () => {
    const { save, store } = await inAccount([named('First career')])
    vi.mocked(store.createSave).mockResolvedValue({
      outcome: 'invalid',
      batch_id: 'b',
      rejections: [],
    })

    expect(await save.createSave(newSave())).toMatchObject({ reason: 'invalid' })
    expect(store.setActiveSave).not.toHaveBeenCalled()
  })

  it('sends the same save again under the same key, so one that landed is not made twice', async () => {
    const { save, store } = await inAccount([])
    vi.mocked(store.createSave).mockRejectedValueOnce(offline())
    const bundle = newSave()

    expect(await save.createSave(bundle)).toMatchObject({ reason: 'unavailable' })
    expect(await save.createSave(bundle)).toEqual({ ok: true })

    const [[, first], [, second]] = vi.mocked(store.createSave).mock.calls
    expect(second).toBe(first)
  })

  it.each(['save_count', 'bytes'] as const)(
    'says so when the save an earlier try stored is what fills the account (%s)',
    async (reason) => {
      const { save, store } = await inAccount([named('First career'), named('Road to Europe')])
      const land = vi.mocked(store.createSave).getMockImplementation()!
      vi.mocked(store.createSave).mockImplementationOnce(async (...sent) => {
        await land(...sent)
        throw offline()
      })
      const bundle = named('Sam Okafor')
      expect(await save.createSave(bundle)).toMatchObject({ reason: 'unavailable' })
      vi.mocked(store.checkCapacity).mockRejectedValue(new StorageError('full', '', { reason }))

      expect(await save.createSave(bundle)).toEqual({
        ok: false,
        reason: 'full',
        refusal: {
          title: '“Sam Okafor” is already in your account',
          text: 'An earlier try saved it. Go back to Saves to open it.',
        },
      })

      // Nobody can say it is there, so the account's own words stand.
      vi.mocked(store.listSaves).mockRejectedValue(offline())
      expect(await save.createSave(bundle)).toMatchObject({
        refusal: { text: expect.stringContaining('Delete') },
      })
    },
  )

  it('counts a save that was stored but won’t load as created, and Retry opens it', async () => {
    const { save, store } = await inAccount([])
    const load = vi.mocked(store.loadSave).getMockImplementation()!
    vi.mocked(store.loadSave).mockRejectedValue(offline())
    const bundle = newSave()

    expect(await save.createSave(bundle)).toEqual({ ok: true })
    expect([save.status, save.cantReach]).toEqual(['checking', true])
    expect(store.setActiveSave).toHaveBeenCalledWith(bundle.save.id)

    vi.mocked(store.loadSave).mockImplementation(load)
    await save.retryAccount()
    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })

  it('goes ahead when landing the open save’s last change finds it deleted', async () => {
    const first = named('First career')
    const { save, store } = await inAccount([first])
    save.edit([{ op: 'update', entity: 'save', row: { ...first.save, name: 'Renamed' } }])
    store.sent[0].reject(offline())
    await vi.waitFor(() => expect(save.saving).toBe('held'))
    await store.deleteSave(first.save.id, 7)
    const bundle = newSave()

    const created = save.createSave(bundle)
    await vi.waitFor(() => expect(store.sent).toHaveLength(2))
    const { batch_id } = store.sent[1].batch
    store.sent[1].resolve({ outcome: 'conflict', batch_id, revision: 0, rows: [] })

    expect(await created).toEqual({ ok: true })
    expect(save.current?.document.save.id).toBe(bundle.save.id)
  })

  it('imports under the next free name', async () => {
    const { save, store } = await inAccount([named('Sam Okafor'), named('Sam Okafor (2)')])

    expect(await save.importSave(named('Sam Okafor (2)'))).toEqual({ ok: true })

    expect(vi.mocked(store.createSave).mock.calls[0][0].save.name).toBe('Sam Okafor (3)')
  })

  it('imports nothing when the names in use can’t be read', async () => {
    const { save, store } = await inAccount([named('First career')])
    vi.mocked(store.listSaves).mockRejectedValue(offline())

    expect(await save.importSave(newSave())).toEqual({ ok: false, reason: 'unavailable' })
    expect(store.createSave).not.toHaveBeenCalled()
  })
})

describe('account mode', () => {
  it('never asks the browser to keep its storage', async () => {
    const storage = { persisted: vi.fn(async () => false), persist: vi.fn(async () => false) }
    const first = named('First career')
    const { save } = await inAccount([first], { storage })

    save.edit([{ op: 'update', entity: 'save', row: { ...first.save, name: 'Renamed' } }])
    await flushPromises()

    expect(storage.persisted).not.toHaveBeenCalled()
    expect(save.backupNudge).toBe(false)
  })

  it('says why a change is held, until it is stored', async () => {
    const first = named('First career')
    const { save, store } = await inAccount([first])
    save.edit([{ op: 'update', entity: 'save', row: { ...first.save, name: 'Renamed' } }])
    store.sent[0].reject(new StorageError('rate_limited', '', { reason: 'batches' }))
    await vi.waitFor(() => expect(save.saving).toBe('held'))
    expect(save.heldBy?.title).toBe('That was too many changes at once')

    save.retry()

    expect(save.heldBy).toBeNull()
  })

  it('keeps the open save when a reload fails but it is still there', async () => {
    const first = named('First career')
    const { save, store } = await inAccount([first, named('Road to Europe')])
    vi.mocked(store.isCurrent).mockResolvedValue(false)
    vi.mocked(store.loadSave).mockRejectedValue(offline())

    await save.checkCurrent()

    expect(save.current?.document.save.id).toBe(first.save.id)
  })
})

describe('leaving the account', () => {
  it('drains with one more try, counts what is left, and drops it with the save', async () => {
    const local = scriptedStore()
    const { save, store, select } = await inAccount([named('First career')])
    expect(await save.drain()).toBe(true)
    expect(save.unsent).toBe(0)
    rename(save, 'Renamed')

    const drained = save.drain()
    await flushPromises()
    store.sent[0].reject(offline())
    await flushPromises()
    store.sent[1].reject(offline())

    expect(await drained).toBe(false)
    expect(store.sent).toHaveLength(2)
    expect(save.unsent).toBe(1)

    select.mockResolvedValue({ mode: 'local', store: local, saveId: null })
    await save.continueWithoutAccount()

    expect(select).toHaveBeenLastCalledWith(expect.objectContaining({ localOnly: true }))
    expect([save.status, save.mode, save.current, save.unsent]).toEqual(['empty', 'local', null, 0])
    expect(store.sent).toHaveLength(2)
  })

  it('waits for a change in flight, and sends nothing queued behind it', async () => {
    const { save, store, select } = await inAccount([named('First career')])
    rename(save, 'Once')
    rename(save, 'Twice')
    select.mockResolvedValue({ mode: 'local', store: scriptedStore(), saveId: null })

    const left = save.continueWithoutAccount()
    await flushPromises()
    expect(save.current).not.toBeNull()
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 1))
    await left

    expect(save.current).toBeNull()
    expect(store.sent).toHaveLength(1)
  })
})
