// What the active save does for an upload (ADR 0010 §3), and for the other tabs
// open on the save it moves.
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it, vi } from 'vite-plus/test'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'
import { player } from '#specs/fixtures/utils.ts'
import { inAccount } from '../testing/accountFixtures'
import { holds, named } from '../testing/holds'
import { appliedFor, scriptedStore } from '../testing/scripted-store'

const offline = () => new StorageError('unavailable', 'offline')

/** A save only this browser has, open beside an empty account. */
const inBrowser = async () => {
  const bundle = named('Road to Europe')
  const account = scriptedStore()
  holds(account, [])
  const store = scriptedStore()
  holds(store, [bundle])
  const select = vi.fn(async () => ({ mode: 'local' as const, store, saveId: bundle.save.id }))
  const save = createActiveSave({ select, account, storage: null })
  await save.boot()
  const sign = () =>
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
  return { save, store, account, bundle, select, sign }
}

describe('lending the browser’s save', () => {
  it('waits for queued writes, then refuses edits until the borrower is done', async () => {
    const { save, store, bundle, sign } = await inBrowser()
    sign()
    let finish!: (value: string) => void
    const run = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)))

    const lent = save.lend(run)
    await flushPromises()
    expect(run).not.toHaveBeenCalled()
    store.sent[0].resolve(appliedFor(store.sent[0].batch, 8))
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith(store, bundle.save.id))

    expect(sign()).toEqual({ ok: false, reason: 'reloading' })
    finish('done')
    expect(await lent).toBe('done')
    expect(sign()).toEqual({ ok: true })
  })

  it('takes edits again after the borrower fails', async () => {
    const { save, sign } = await inBrowser()

    await expect(save.lend(() => Promise.reject(offline()))).rejects.toThrow('offline')
    expect(sign()).toEqual({ ok: true })
  })

  it('does not lend it while its changes can’t be stored', async () => {
    const { save, store, sign } = await inBrowser()
    vi.mocked(store.applyBatch).mockRejectedValue(offline())
    sign()
    const run = vi.fn()

    expect(await save.lend(run)).toBeNull()
    expect(run).not.toHaveBeenCalled()
  })

  it('has none to lend when the save is the account’s, or there is no save', async () => {
    const run = vi.fn()
    const { save } = await inAccount([named('In the account')])
    const none = createActiveSave({
      select: async () => ({ mode: 'local', store: scriptedStore(), saveId: null }),
      account: scriptedStore(),
    })
    await none.boot()

    expect(await save.lend(run)).toBeNull()
    expect(await none.lend(run)).toBeNull()
    expect(run).not.toHaveBeenCalled()
  })
})

describe('going on from the uploaded copy', () => {
  it('opens it in the account, marks it active, and writes there', async () => {
    const { save, store, account } = await inBrowser()
    const uploaded = named('Road to Europe (2)')
    holds(account, [uploaded])

    await save.lend(() => save.openUploaded(uploaded.save.id))

    expect(save.mode).toBe('account')
    expect(save.browser).toBeNull()
    expect(save.current?.document.save.name).toBe('Road to Europe (2)')
    expect(account.setActiveSave).toHaveBeenCalledWith(uploaded.save.id)
    save.edit([{ op: 'create', entity: 'player', row: player(uploaded.clubs[0].id) }])
    expect(account.sent).toHaveLength(1)
    expect(store.sent).toHaveLength(0)
  })

  it('offers Retry when it won’t load, since the account has it by now', async () => {
    const { save, account } = await inBrowser()
    vi.mocked(account.loadSave).mockRejectedValue(offline())

    await save.lend(() => save.openUploaded('uploaded'))

    expect(save.status).toBe('checking')
    expect(save.cantReach).toBe(true)
  })
})

describe('a save another tab uploaded', () => {
  const goneFromBrowser = async () => {
    const tab = await inBrowser()
    vi.mocked(tab.store.isCurrent).mockResolvedValue(false)
    holds(tab.store, [])
    return tab
  }

  it('opens from the account when this tab is signed in', async () => {
    const { save, account, select } = await goneFromBrowser()
    const uploaded = named('Road to Europe')
    holds(account, [uploaded])
    select.mockImplementation(
      async () => ({ mode: 'account', store: account, saveId: uploaded.save.id }) as never,
    )

    await save.checkCurrent()

    expect(save.status).toBe('ready')
    expect(save.mode).toBe('account')
    expect(save.current?.document.save.id).toBe(uploaded.save.id)
  })

  it('was deleted, as far as a signed-out tab can tell', async () => {
    const { save, store, select } = await goneFromBrowser()
    select.mockResolvedValue({ mode: 'local', store, saveId: null } as never)

    await save.checkCurrent()

    expect(save.status).toBe('empty')
  })
})
