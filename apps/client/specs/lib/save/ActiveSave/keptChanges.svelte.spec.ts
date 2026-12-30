// Unsent changes through an ended session (ADR 0025 §4): kept as it ends, and
// replayed once their save is open for the same user. The browser's storage is
// real; the test answers for the account.
import { StorageError, type Batch, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { session } from '#lib/auth/session.svelte.ts'
import { createActiveSave, type ActiveSave } from '#lib/save/active-save.svelte.ts'
import { openLocalStore, type LocalStore, type PendingWrites } from '#lib/storage/local.ts'
import { selectStore } from '#lib/storage/selector.ts'
import { id, player } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { batch } from '#specs/lib/storage/testing/fixtures.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'
import { rename } from '../testing/accountFixtures'
import { holds, named } from '../testing/holds'
import { appliedFor, scriptedStore, type ScriptedStore } from '../testing/scripted-store'

const USER = 'kp_sam'
const over = () => new StorageError('unauthenticated', 'the session is over')
const cleanups: (() => void)[] = []

const signIn = (userId = USER) => {
  session.expired = false
  session.status = { kind: 'signed-in', userId, email: null }
}
/** As `session.fetch` does it: the user is forgotten in the same step. */
const expire = () => {
  session.expired = true
  session.status = { kind: 'signed-out' }
  flushSync()
}

beforeEach(() => signIn())

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
  session.expired = false
  session.status = { kind: 'signed-out' }
  await flushPromises()
})

/** A page load over the browser `name`, in an account holding `bundles`. */
const visit = async (bundles: SaveBundle[], name = `fmsp-kept-${id()}`) => {
  const local = await openLocalStore({ name })
  const store = scriptedStore()
  holds(store, bundles)
  const openLocal = async () => local
  const save = createActiveSave({
    account: store,
    storage: null,
    openLocal,
    select: (request) =>
      selectStore({
        ...request,
        account: store,
        openLocal,
        session: {
          status: session.status,
          unreachable: false,
          start: async () => null,
          retry: async () => {},
        },
      }),
  })
  const unfollow = $effect.root(() => {
    $effect(() => save.followSession())
  })
  let closed = false
  /** The tab closes, which lets go of its locks. */
  const leave = async () => {
    if (closed) {
      return
    }
    closed = true
    unfollow()
    session.expired = false
    // Going on without an account drops what was being replayed. A closed tab drops nothing.
    vi.spyOn(local, 'dropPendingWrites').mockResolvedValue()
    await save.continueWithoutAccount()
    local.close()
  }
  cleanups.push(() => void leave())
  await save.boot()
  flushSync()
  return { save, store, local, name, leave }
}

const stashOf = (bundle: SaveBundle, more: Partial<PendingWrites> = {}): PendingWrites => ({
  id: id(),
  user_id: USER,
  save_id: bundle.save.id,
  save_name: bundle.save.name,
  in_flight: null,
  waiting: [],
  queued: [renaming(bundle, 'Kept name')],
  ...more,
})
const renaming = (bundle: SaveBundle, name: string, version = 1): Batch =>
  batch([{ op: 'update', entity: 'save', row: { ...bundle.save, name, version } }])

/** A browser that kept `stashes`, for the visit after. */
const keeping = async (...stashes: PendingWrites[]): Promise<string> => {
  const name = `fmsp-kept-${id()}`
  const local = await openLocalStore({ name })
  for (const stash of stashes) {
    await local.keepPendingWrites(stash)
  }
  local.close()
  return name
}

const sent = (store: ScriptedStore, count: number) =>
  vi.waitFor(() => expect(store.sent).toHaveLength(count))
const apply = (store: ScriptedStore, at: number, revision = 8) =>
  store.sent[at].resolve(appliedFor(store.sent[at].batch, revision))
const left = (local: LocalStore, count: number) =>
  vi.waitFor(async () => expect(await local.pendingWrites()).toHaveLength(count))
/** Long enough for a stash that is waiting its turn to have looked, and looked again. */
const looked = () => new Promise((resolve) => setTimeout(resolve, 600))
const nameOf = (save: ActiveSave) => save.current?.document.save.name

describe('a session that ends by itself', () => {
  it('keeps what is unsent at once, without a click', async () => {
    const first = named('First career')
    const { save, store, local } = await visit([first])
    rename(save, 'Renamed')
    rename(save, 'Renamed again')

    expire()
    await save.kept.settled()

    expect(save.kept.stored).toBe(true)
    expect(await local.pendingWrites()).toEqual([
      {
        id: expect.any(String),
        user_id: USER,
        save_id: first.save.id,
        save_name: 'Renamed again',
        in_flight: store.sent[0].batch,
        waiting: [],
        queued: [
          {
            batch_id: expect.any(String),
            writes: [
              {
                op: 'update',
                entity: 'save',
                row: { ...first.save, name: 'Renamed again', version: 1 },
              },
            ],
          },
        ],
      },
    ])
  })

  it('keeps nothing when everything was sent, until a field commits as the modal opens', async () => {
    const { save, local } = await visit([named('First career')])

    expire()
    await save.kept.settled()
    expect([save.kept.stored, await local.pendingWrites()]).toEqual([false, []])
    rename(save, 'One')
    rename(save, 'Two')
    save.commit(batch([]))
    await save.kept.settled()

    expect(save.kept.stored).toBe(true)
    expect(await local.pendingWrites()).toMatchObject([{ save_name: 'Two' }])
  })

  it('does not say changes are kept when the browser would not take them', async () => {
    const { save, local } = await visit([named('First career')])
    vi.spyOn(local, 'keepPendingWrites').mockRejectedValue(new StorageError('full', 'full'))
    rename(save)

    expire()
    await save.kept.settled()

    expect(save.kept.stored).toBe(false)
  })

  it('clears only this expiry’s stash when the user goes on without an account', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const waiting = stashOf(second)
    const { save, store, local } = await visit([first, second])
    await local.keepPendingWrites(waiting)
    rename(save)
    store.sent[0].reject(over())
    expire()
    await save.kept.settled()
    expect(await local.pendingWrites()).toHaveLength(2)

    await save.continueWithoutAccount()

    expect(await local.pendingWrites()).toEqual([waiting])
    expect(save.kept.stored).toBe(false)
  })

  it('leaves waiting stashes alone in a sign-out on purpose', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const stash = stashOf(first, { user_id: 'kp_other' })
    const { save, local } = await visit([first, second], await keeping(stash))

    session.status = { kind: 'signed-out' }
    await save.continueWithoutAccount()

    expect(await local.pendingWrites()).toEqual([stash])
  })

  it('keeps a replay cut short in its own place, with what was changed since', async () => {
    const first = named('First career')
    const stash = stashOf(first)
    const { save, store, local } = await visit([first], await keeping(stash))
    await sent(store, 1)
    store.sent[0].reject(over())
    await save.settled()
    rename(save, 'Later')

    expire()
    await save.kept.settled()

    const kept = await local.pendingWrites()
    expect(kept).toMatchObject([{ id: stash.id, in_flight: stash.queued[0], save_name: 'Later' }])
    expect(kept[0].queued).toMatchObject([{ writes: [{ row: { name: 'Later' } }] }])
  })
})

describe('the same user back', () => {
  it('opens the stash’s save, marks it active, and sends the stash in order', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const stash = stashOf(second, {
      in_flight: renaming(second, 'In flight'),
      waiting: [batch([])],
    })
    const name = await keeping(stash)
    const { save, store, local } = await visit([first, second], name)
    vi.mocked(store.setActiveSave).mockRejectedValue(new StorageError('unavailable', 'offline'))

    expect(save.current?.document.save.id).toBe(second.save.id)
    expect(store.setActiveSave).toHaveBeenCalledWith(second.save.id)
    await sent(store, 1)
    // Shown before the account has it.
    expect(nameOf(save)).toBe('Kept name')
    apply(store, 0)
    await sent(store, 2)
    apply(store, 1, 9)
    await sent(store, 3)
    expect(store.sent.map((s) => s.batch.batch_id)).toEqual([
      stash.in_flight!.batch_id,
      stash.waiting[0].batch_id,
      stash.queued[0].batch_id,
    ])
    expect(store.sent[2].batch.writes).toMatchObject([{ row: { version: 2 } }])
    expect(await local.pendingWrites()).toHaveLength(1)
    apply(store, 2, 10)

    await left(local, 0)
    expect(save.notSaved).toBeNull()
  })

  it('replays through a real expiry and the visit after it', async () => {
    const first = named('First career')
    const before = await visit([first])
    rename(before.save, 'Renamed')
    before.store.sent[0].reject(over())
    expire()
    await before.save.kept.settled()
    const [stash] = await before.local.pendingWrites()

    signIn()
    const { store, local } = await visit([first], before.name)
    // The old page still has its connection, but its session is over for good.
    await sent(store, 1)
    expect(store.sent[0].batch).toEqual(stash.in_flight)
    apply(store, 0)

    await left(local, 0)
  })

  it('leaves another user’s stash alone', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const stash = stashOf(second, { user_id: 'kp_other' })
    const { save, store, local } = await visit([first, second], await keeping(stash))
    await save.openSave(second.save.id)
    await flushPromises()

    expect(save.kept.waiting).toEqual([])
    expect(store.sent).toEqual([])
    expect(await local.pendingWrites()).toEqual([stash])
  })

  it.each(['conflict', 'invalid', 'full'] as const)(
    'drops a stash refused as %s, reloads, and replays the next',
    async (how) => {
      const first = named('First career')
      const [lost, next] = [
        stashOf(first, { in_flight: renaming(first, 'Lost') }),
        stashOf(first, { queued: [renaming(first, 'Next')] }),
      ]
      const { save, store, local } = await visit([first], await keeping(lost, next))
      await sent(store, 1)
      const { batch_id } = store.sent[0].batch
      if (how === 'conflict') {
        store.sent[0].resolve({ outcome: how, batch_id, revision: 9, rows: [] })
      } else if (how === 'invalid') {
        store.sent[0].resolve({ outcome: how, batch_id, rejections: [] })
      } else {
        store.sent[0].reject(new StorageError('full', 'full'))
      }

      await sent(store, 2)
      expect([save.notSaved, save.notSavedKept]).toEqual([how, true])
      expect(await local.pendingWrites()).toEqual([next])
      expect(store.sent[1].batch).toEqual(next.queued[0])
      apply(store, 1)
      await left(local, 0)
      expect(save.notSaved).toBe(how)
    },
  )

  it('keeps the stash through a temporary failure, until Retry sends it', async () => {
    const first = named('First career')
    const { save, store, local } = await visit([first], await keeping(stashOf(first)))
    await sent(store, 1)
    store.sent[0].reject(new StorageError('unavailable', 'offline'))
    await save.settled()

    expect(save.saving).toBe('held')
    expect(nameOf(save)).toBe('Kept name')
    expect(await local.pendingWrites()).toHaveLength(1)
    save.retry()
    await sent(store, 2)
    apply(store, 1)

    await left(local, 0)
  })

  it('drops a held replay’s stash when the user discards it to open another save', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const { save, store, local } = await visit([first, second], await keeping(stashOf(first)))
    await sent(store, 1)
    store.sent[0].reject(new StorageError('unavailable', 'offline'))
    await save.settled()
    vi.mocked(store.loadSave).mockRejectedValueOnce(new StorageError('unavailable', 'offline'))
    await save.openSave(second.save.id, { discard: true })
    // Nothing is lost until the other save has loaded.
    expect(await local.pendingWrites()).toHaveLength(1)

    expect(await save.openSave(second.save.id, { discard: true })).toEqual({ outcome: 'opened' })

    expect(await local.pendingWrites()).toEqual([])
    expect(save.kept.waiting).toEqual([])
  })

  it('drops only a held replay’s stash when the user signs out anyway', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const [other, held] = [stashOf(second), stashOf(first)]
    const { save, store, local } = await visit([first, second], await keeping(other, held))
    await sent(store, 1)
    store.sent[0].reject(new StorageError('unavailable', 'offline'))
    await save.settled()

    session.status = { kind: 'signed-out' }
    await save.continueWithoutAccount()

    expect(await local.pendingWrites()).toEqual([other])
  })

  it('waits while an import or a reload has the save', async () => {
    const first = named('First career')
    const { save, store } = await visit([first], await keeping(stashOf(first)))
    save.reloading = true
    await looked()
    expect(store.sent).toEqual([])

    save.reloading = false

    await sent(store, 1)
  })

  it('waits behind a change that is held, and goes once Retry has stored that', async () => {
    const first = named('First career')
    const stash = stashOf(first)
    const { save, store } = await visit([first], await keeping(stash))
    rename(save, 'Made first')
    store.sent[0].reject(new StorageError('unavailable', 'offline'))
    await looked()
    expect(store.sent).toHaveLength(1)

    save.retry()
    await sent(store, 2)
    apply(store, 1)

    await sent(store, 3)
    expect(store.sent[2].batch).toEqual(stash.queued[0])
  })

  it('lets another tab replay once this tab’s session is over', async () => {
    const first = named('First career')
    const name = await keeping(stashOf(first))
    const one = await visit([first], name)
    await sent(one.store, 1)
    one.store.sent[0].reject(over())
    await one.save.settled()
    expire()
    await one.save.kept.settled()

    signIn()
    const two = await visit([first], name)

    await sent(two.store, 1)
  })

  it('sends a stash the browser won’t drop only once', async () => {
    const first = named('First career')
    const { save, store, local } = await visit([first], await keeping(stashOf(first)))
    vi.spyOn(local, 'dropPendingWrites').mockRejectedValue(new StorageError('unavailable', 'no'))
    await sent(store, 1)
    const loads = vi.mocked(store.loadSave).mock.calls.length
    apply(store, 0)

    await vi.waitFor(() =>
      expect(vi.mocked(store.loadSave).mock.calls.length).toBeGreaterThan(loads),
    )
    await save.settled()
    await flushPromises()
    expect(store.sent).toHaveLength(1)
  })

  it('sends changes that no longer fit the save without showing them', async () => {
    const first = named('First career')
    const orphan = batch([{ op: 'create', entity: 'player', row: player(id(), 'Nobody') }])
    const { save, store } = await visit(
      [first],
      await keeping(stashOf(first, { queued: [orphan] })),
    )
    await sent(store, 1)

    expect(save.current?.document.players).toHaveLength(first.players.length)
  })

  it('replays in one tab only, and in the other once that one closes', async () => {
    const first = named('First career')
    const name = await keeping(stashOf(first))
    const one = await visit([first], name)
    await sent(one.store, 1)
    const two = await visit([first], name)
    await flushPromises()
    expect(two.store.sent).toEqual([])
    one.store.sent[0].reject(new StorageError('unavailable', 'offline'))

    await one.leave()

    await sent(two.store, 1)
  })

  it('leaves the stash to another tab’s next visit when this save closed first', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const name = await keeping(stashOf(first))
    const one = await visit([first, second], name)
    await sent(one.store, 1)
    const two = await visit([first, second], name)
    await two.save.openSave(second.save.id)
    one.store.sent[0].reject(new StorageError('unavailable', 'offline'))
    await one.leave()
    await flushPromises()

    expect(two.store.sent).toEqual([])
    expect(await two.local.pendingWrites()).toHaveLength(1)
  })
})

describe('changes waiting for a save that isn’t open', () => {
  it('are told of once for each save, and wait behind a local save', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const name = await keeping(stashOf(first), stashOf(second), stashOf(first))
    const browser = await openLocalStore({ name })
    await browser.createSave(newSave(), id())
    browser.close()
    const { save, store } = await visit([first, second], name)

    expect(save.mode).toBe('local')
    await vi.waitFor(() =>
      expect(save.kept.waiting).toEqual([
        { id: first.save.id, name: 'First career' },
        { id: second.save.id, name: 'Road to Europe' },
      ]),
    )
    expect(store.sent).toEqual([])
    save.kept.dismiss(first.save.id)
    expect(save.kept.waiting).toHaveLength(1)
  })

  it('go when their save was deleted elsewhere, which is said', async () => {
    const [first, gone] = [named('First career'), named('Road to Europe')]
    const { save, local } = await visit([first], await keeping(stashOf(gone), stashOf(gone)))

    expect(nameOf(save)).toBe('First career')
    expect(save.kept.deleted).toEqual(['Road to Europe'])
    expect(await local.pendingWrites()).toEqual([])
  })

  it('go when the list of saves shows theirs was deleted since', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const { save, store, local } = await visit([first, second])
    await local.keepPendingWrites(stashOf(second))
    await local.keepPendingWrites(stashOf(second, { user_id: 'kp_other' }))
    vi.mocked(store.listSaves).mockRejectedValueOnce(new StorageError('unavailable', 'offline'))
    await expect(save.listSaves()).rejects.toMatchObject({ kind: 'unavailable' })
    await save.listSaves()
    expect(await local.pendingWrites()).toHaveLength(2)
    await store.deleteSave(second.save.id, 7)

    await save.listSaves()

    expect(save.kept.deleted).toEqual(['Road to Europe'])
    expect(await local.pendingWrites()).toMatchObject([{ user_id: 'kp_other' }])
  })

  it.each([true, false])('go when the replay finds the save gone (listed: %s)', async (listed) => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const { save, store, local } = await visit([first, second], await keeping(stashOf(second)))
    await sent(store, 1)
    await store.deleteSave(second.save.id, 7)
    if (!listed) {
      vi.mocked(store.listSaves).mockRejectedValue(new StorageError('unavailable', 'offline'))
    }
    store.sent[0].resolve({
      outcome: 'conflict',
      batch_id: store.sent[0].batch.batch_id,
      revision: 0,
      rows: [{ reason: 'gone', entity: 'save', id: second.save.id }],
    })
    await save.settled()

    expect(save.notSaved).toBeNull()
    expect(save.kept.deleted).toEqual(listed ? ['Road to Europe'] : [])
    expect(await local.pendingWrites()).toHaveLength(listed ? 0 : 1)
    expect(save.current?.document.save.id).toBe((listed ? first : second).save.id)
  })

  it.each(['open', 'other'])('go with the %s save when the user deletes it', async (which) => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    const { save, store, local } = await visit([first, second])
    const target = which === 'open' ? first : second
    await local.keepPendingWrites(stashOf(target))

    const deleted =
      which === 'open'
        ? await save.deleteOpenSave(target.save.id)
        : await save.deleteOther(target.save.id, 7)

    expect(deleted).toEqual({ outcome: 'deleted' })
    expect(await local.pendingWrites()).toEqual([])
    expect(save.kept.deleted).toEqual([])
    expect(store.sent).toEqual([])
  })
})
