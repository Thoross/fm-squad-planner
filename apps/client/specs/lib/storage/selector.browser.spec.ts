// The selector over real IndexedDB (ADR 0002 §9): a local save wins, then a
// session's account, and with neither the local store is handed over empty.
import { StorageError } from '@thoross/fm-squad-planner-shared'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { SessionStatus } from '#lib/auth/session.svelte.ts'
import { openLocalStore, type LocalStore, type PendingWrites } from '#lib/storage/local.ts'
import { nextSave, selectStore, type SelectOptions } from '#lib/storage/selector.ts'
import { row } from '#specs/lib/save/testing/rows.ts'
import { scriptedStore } from '#specs/lib/save/testing/scripted-store.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'

const opened: LocalStore[] = []

async function open(name: string): Promise<LocalStore> {
  const store = await openLocalStore({ name })
  opened.push(store)
  return store
}

afterEach(() => {
  for (const store of opened.splice(0)) {
    store.close()
  }
})

const signedIn: SessionStatus = { kind: 'signed-in', userId: 'kp_sam', email: null }

/** A session that settles as `after` once it is asked. */
function sessionThat(
  after: SessionStatus | 'unreachable',
  from: SessionStatus['kind'] = 'restoring',
) {
  const session = {
    status: { kind: from } as SessionStatus,
    unreachable: false,
    settle: () => {
      session.unreachable = after === 'unreachable'
      session.status = after === 'unreachable' ? { kind: 'restoring' } : after
      return Promise.resolve(null)
    },
    start: vi.fn(() => session.settle()),
    retry: vi.fn(async () => void (await session.settle())),
  }
  return session
}

function select(options: Partial<SelectOptions> = {}) {
  const account = scriptedStore()
  vi.mocked(account.setActiveSave).mockResolvedValue()
  const checking = vi.fn()
  const run = () =>
    selectStore({ account, checking, openLocal: () => open(`fmsp-select-${id()}`), ...options })
  return { account, checking, run }
}

describe('selectStore', () => {
  it('opens the local save when there is one', async () => {
    const name = `fmsp-select-${id()}`
    const save = newSave()
    await (await open(name)).createSave(save, id())

    const session = sessionThat(signedIn)
    const { run, checking } = select({ openLocal: () => open(name), session })

    expect(await run()).toMatchObject({ mode: 'local', saveId: save.save.id })
    expect(checking).not.toHaveBeenCalled()
    expect(session.start).not.toHaveBeenCalled()
  })

  it('hands over the local store, empty, when there is none', async () => {
    const selection = await select().run()

    expect(selection).toMatchObject({ mode: 'local', saveId: null })
    await expect(selection.store.listSaves()).resolves.toEqual([])
  })

  it('rejects as the local store does when storage is blocked', async () => {
    const blocked = {
      open: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    } as unknown as IDBFactory

    const { run, checking } = select({ openLocal: () => openLocalStore({ indexedDB: blocked }) })

    await expect(run()).rejects.toMatchObject({ kind: 'unavailable' })
    expect(checking).not.toHaveBeenCalled()
  })
})

describe('selectStore with no local save', () => {
  it.each(['signed-out', 'unavailable'] as const)('asks nobody when %s', async (kind) => {
    const session = sessionThat(signedIn, kind)
    const { run, checking, account } = select({ session })

    expect(await run()).toMatchObject({ mode: 'local', saveId: null })
    expect(checking).not.toHaveBeenCalled()
    expect(session.start).not.toHaveBeenCalled()
    expect(account.listSaves).not.toHaveBeenCalled()
  })

  it('asks nobody when told to stay local', async () => {
    const session = sessionThat(signedIn)
    const { run } = select({ session, localOnly: true })

    expect(await run()).toMatchObject({ mode: 'local', saveId: null })
    expect(session.start).not.toHaveBeenCalled()
  })

  it('opens the account’s active save', async () => {
    const { run, account, checking } = select({ session: sessionThat(signedIn) })
    const active = row({ is_active: true })
    vi.mocked(account.listSaves).mockResolvedValue([row(), active])

    expect(await run()).toMatchObject({ mode: 'account', store: account, saveId: active.id })
    expect(checking).toHaveBeenCalledOnce()
    expect(account.setActiveSave).not.toHaveBeenCalled()
  })

  it('opens the one edited last when none is active, and marks it', async () => {
    const { run, account } = select({ session: sessionThat(signedIn) })
    const latest = row({ edited_at: '2026-12-20T12:00:00.000Z' })
    vi.mocked(account.listSaves).mockResolvedValue([row(), latest, row()])
    vi.mocked(account.setActiveSave).mockRejectedValue(new StorageError('unavailable', 'offline'))

    expect(await run()).toMatchObject({ saveId: latest.id })
    expect(account.setActiveSave).toHaveBeenCalledWith(latest.id)
  })

  describe('with changes kept from an ended session', () => {
    const stash = (save_id: string, user_id = 'kp_sam'): PendingWrites => ({
      id: id(),
      user_id,
      save_id,
      save_name: 'Road to Europe',
      in_flight: null,
      waiting: [],
      queued: [],
    })
    const withStashes = async (stashes: PendingWrites[]) => {
      const local = await open(`fmsp-select-${id()}`)
      for (const each of stashes) {
        await local.keepPendingWrites(each)
      }
      return { local, ...select({ session: sessionThat(signedIn), openLocal: async () => local }) }
    }
    const active = row({ is_active: true })
    const [older, newer] = [row(), row()]

    it('opens the save of the user’s newest, which is not active until it loads', async () => {
      const { run, account } = await withStashes([
        stash(older.id),
        stash(newer.id),
        stash(older.id, 'kp_other'),
      ])
      vi.mocked(account.listSaves).mockResolvedValue([active, older, newer])

      expect(await run()).toMatchObject({ saveId: newer.id, resumes: true })
      expect(account.setActiveSave).not.toHaveBeenCalled()
    })

    it('opens the usual save when theirs is gone, and hands back the list that shows it', async () => {
      const [gone, theirs] = [stash(id()), stash(id(), 'kp_other')]
      const { run, account } = await withStashes([gone, theirs])
      vi.mocked(account.listSaves).mockResolvedValue([active])

      const selection = await run()

      expect(selection).toMatchObject({ saveId: active.id, saves: [active] })
      expect(selection).not.toHaveProperty('resumes')
    })

    it('keeps them while the saves can’t be listed', async () => {
      const gone = stash(id())
      const { run, account, local } = await withStashes([gone])
      vi.mocked(account.listSaves).mockRejectedValue(new StorageError('unavailable', 'offline'))

      await expect(run()).rejects.toMatchObject({ kind: 'unavailable' })
      expect(await local.pendingWrites()).toEqual([gone])
    })

    it('opens the usual save when they can’t be read', async () => {
      const { run, account, local } = await withStashes([stash(newer.id)])
      vi.mocked(account.listSaves).mockResolvedValue([active, newer])
      vi.spyOn(local, 'pendingWrites').mockRejectedValue(new StorageError('unavailable', 'no'))

      expect(await run()).toMatchObject({ saveId: active.id })
    })
  })

  it('has nothing to open in an empty account', async () => {
    const { run, account } = select({ session: sessionThat(signedIn) })
    vi.mocked(account.listSaves).mockResolvedValue([])

    expect(await run()).toMatchObject({ mode: 'account', store: account, saveId: null })
    expect(account.setActiveSave).not.toHaveBeenCalled()
  })

  it('stays local when the session turns out to be over', async () => {
    const { run, account } = select({ session: sessionThat({ kind: 'signed-out' }) })

    expect(await run()).toMatchObject({ mode: 'local', saveId: null })
    expect(account.listSaves).not.toHaveBeenCalled()
  })

  it('rejects while the sign-in host is unreachable, then retries it', async () => {
    const session = sessionThat('unreachable')
    const { run, account } = select({ session })
    vi.mocked(account.listSaves).mockResolvedValue([])

    await expect(run()).rejects.toMatchObject({ kind: 'unavailable' })
    session.settle = () => {
      session.unreachable = false
      session.status = signedIn
      return Promise.resolve(null)
    }

    expect(await run()).toMatchObject({ mode: 'account' })
    expect(session.retry).toHaveBeenCalledOnce()
  })
})

describe('nextSave', () => {
  it('prefers the active save to a later edit', () => {
    const active = row({ is_active: true })
    expect(nextSave([row({ edited_at: '2026-12-25T00:00:00.000Z' }), active])).toBe(active)
    expect(nextSave([])).toBeUndefined()
  })
})
