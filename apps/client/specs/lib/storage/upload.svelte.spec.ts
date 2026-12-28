// Uploading a browser save (ADR 0010) over real IndexedDB, with a scripted
// account. Only `setTimeout` is faked, for the waits between retries.
import {
  StorageError,
  validateSave,
  type Rejection,
  type SaveBundle,
  type StorageErrorDetail,
  type StorageErrorKind,
} from '@thoross/fm-squad-planner-shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { SessionStatus } from '#lib/auth/session.svelte.ts'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { openLocalStore, type LocalStore } from '#lib/storage/local.ts'
import { selectStore } from '#lib/storage/selector.ts'
import { Upload } from '#lib/storage/upload.svelte.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id, player } from '#specs/fixtures/utils.ts'
import { holds, named } from '../save/testing/holds'
import { scriptedStore, type ScriptedStore } from '../save/testing/scripted-store'
import { fullSave, takeSeasonSnapshot } from './testing/fixtures'

const realSetTimeout = setTimeout
/** Poll in real time: `vi.waitFor` would run the fake waits too. */
const until = async (holdsNow: () => unknown): Promise<void> => {
  for (let tries = 0; ; tries++) {
    try {
      await holdsNow()
      return
    } catch (error) {
      if (tries === 100) {
        throw error
      }
      await new Promise((resolve) => realSetTimeout(resolve, 10))
    }
  }
}
/** Long enough for IndexedDB and every promise to settle, to show nothing happened. */
const aMoment = () => new Promise((resolve) => realSetTimeout(resolve, 50))

const USER = 'kp_sam'
const signedIn = (userId = USER): SessionStatus => ({ kind: 'signed-in', userId, email: null })
const failing = (kind: StorageErrorKind, detail?: StorageErrorDetail & { cause?: unknown }) =>
  new StorageError(kind, 'scripted', detail)

const opened: LocalStore[] = []
const cleanups: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  vi.useRealTimers()
  cleanups.splice(0).forEach((cleanup) => cleanup())
  opened.splice(0).forEach((store) => store.close())
})

const called = (name: string): SaveBundle => {
  const bundle = newSave()
  return { ...bundle, save: { ...bundle.save, name } }
}

interface Visit {
  readonly status?: SessionStatus
  readonly account?: ScriptedStore
  readonly prepare?: (local: LocalStore) => Promise<unknown>
}

/** One visit by a tab: the app booted over the browser's database `name`, the root layout's effect running. */
const visit = async (name: string, { status = signedIn(), account, prepare }: Visit = {}) => {
  const local = await openLocalStore({ name })
  opened.push(local)
  await prepare?.(local)
  if (account === undefined) {
    account = scriptedStore()
    holds(account, [])
  }
  const save = createActiveSave({
    account,
    storage: null,
    select: () => selectStore({ account, openLocal: async () => local }),
  })
  const session = $state({ status, signIn: vi.fn(async () => {}) })
  const upload = new Upload({ save, session })
  cleanups.push(
    $effect.root(() => {
      $effect(() => upload.follow())
    }),
  )
  await save.boot()
  return { local, account, save, session, upload, name }
}

/** A first visit with `bundle` in the browser. */
const withSave = async (bundle = called('Road to Europe'), options: Visit = {}) => {
  const name = `fmsp-upload-${id()}`
  const local = await openLocalStore({ name })
  await local.createSave(bundle, id())
  local.close()
  return { ...(await visit(name, options)), bundle }
}
type Tab = Awaited<ReturnType<typeof visit>>

const isAsking = ({ upload }: Pick<Tab, 'upload'>) =>
  until(() => expect(upload.step).toEqual({ kind: 'asking', room: 'yes' }))
const failed = ({ upload }: Pick<Tab, 'upload'>) =>
  until(() => expect(upload.step.kind).toBe('failed'))
const landed = ({ save, upload }: Pick<Tab, 'save' | 'upload'>) =>
  until(() => {
    expect(save.mode).toBe('account')
    expect(upload.step.kind).toBe('idle')
  })
const sentTo = (account: ScriptedStore) => vi.mocked(account.createSave).mock.calls
const calls = (account: ScriptedStore, times: number) =>
  until(() => expect(account.createSave).toHaveBeenCalledTimes(times))
const isLocal = async ({ local }: Pick<Tab, 'local'>, bundle: SaveBundle) =>
  (await local.listSaves()).some((save) => save.id === bundle.save.id)

/** Use up the three retries. */
const runOut = async ({ account, upload }: Pick<Tab, 'account' | 'upload'>) => {
  for (const [index, wait] of [1_000, 3_000, 9_000].entries()) {
    await calls(account, index + 1)
    await until(() => expect(upload.step).toMatchObject({ stillTrying: true }))
    // The wait starts after the step changes.
    await until(() => expect(vi.getTimerCount()).toBe(1))
    vi.advanceTimersByTime(wait)
  }
}

describe('the prompt', () => {
  it('opens as someone signs in with a save in this browser', async () => {
    const tab = await withSave(undefined, { status: { kind: 'restoring' } })
    await aMoment()
    expect(tab.upload.offered).toBe(false)
    expect(tab.upload.showing).toBe(false)

    tab.session.status = signedIn()

    await isAsking(tab)
    expect(tab.upload.offered).toBe(true)
    expect(tab.upload.showing).toBe(true)
    expect(tab.account.createSave).not.toHaveBeenCalled()
  })

  it('does not open without a save in this browser', async () => {
    const account = scriptedStore()
    holds(account, [named('In the account')])
    const { upload } = await visit(`fmsp-upload-${id()}`, { account })
    await aMoment()

    expect(upload.offered).toBe(false)
    expect(upload.step.kind).toBe('idle')
  })

  it('does not open again for a user who kept the save here, but does for another', async () => {
    const first = await withSave()
    await isAsking(first)
    first.upload.dismiss()
    expect(first.upload.showing).toBe(false)
    await until(async () => expect(await first.local.uploadDeclined(USER)).toBe(true))

    const second = await visit(first.name)
    await aMoment()
    expect(second.upload.step.kind).toBe('idle')
    expect(second.upload.offered).toBe(true)

    second.session.status = { kind: 'signed-out' }
    await aMoment()
    second.session.status = signedIn('kp_alex')
    await isAsking(second)
  })

  it('opens when asked for, whatever was declined', async () => {
    const tab = await withSave(undefined, { prepare: (local) => local.declineUpload(USER) })
    await aMoment()
    expect(tab.upload.step.kind).toBe('idle')

    tab.upload.ask()

    await isAsking(tab)
  })

  it('does not open for `ask` with nobody signed in', async () => {
    const tab = await withSave(undefined, { status: { kind: 'signed-out' } })
    tab.upload.ask()
    await aMoment()

    expect(tab.upload.step.kind).toBe('idle')
  })

  it('opens when the browser can’t say what it kept, and closes when it can’t keep a no', async () => {
    const unreadable = () => Promise.reject(failing('unavailable'))
    const tab = await withSave(undefined, {
      prepare: async (local) => {
        vi.spyOn(local, 'pendingUpload').mockImplementation(unreadable)
        vi.spyOn(local, 'uploadDeclined').mockImplementation(unreadable)
        vi.spyOn(local, 'declineUpload').mockImplementation(unreadable)
      },
    })
    await isAsking(tab)

    tab.upload.dismiss()
    await aMoment()

    expect(tab.upload.step.kind).toBe('idle')
  })

  it('opens once when it is asked for as the session starts', async () => {
    const tab = await withSave(undefined, { status: { kind: 'signed-out' } })
    tab.session.status = signedIn()
    await until(() => expect(tab.upload.offered).toBe(true))
    tab.upload.ask()

    await isAsking(tab)
    await aMoment()
    expect(tab.account.checkCapacity).toHaveBeenCalledTimes(1)
  })
})

describe('the capacity check', () => {
  const blockedBy = async (error: StorageError) => {
    const account = scriptedStore()
    holds(account, [])
    vi.mocked(account.checkCapacity).mockRejectedValue(error)
    const tab = await withSave(undefined, { account })
    await until(() => expect(tab.upload.step).not.toMatchObject({ room: 'checking' }))
    await until(() => expect(tab.upload.step.kind).toBe('asking'))
    return tab
  }

  it.each([
    ['save_count', 'Your account already holds three saves', 'Delete one to upload this.'],
    ['bytes', 'There isn’t room for this save', expect.stringContaining('10 MiB')],
  ] as const)(
    'refuses a full account by %s, and Upload does nothing',
    async (reason, title, text) => {
      const tab = await blockedBy(failing('full', { reason }))
      await until(() => expect(tab.upload.step).toEqual({ kind: 'asking', room: { title, text } }))

      tab.upload.accept()
      await aMoment()

      expect(tab.account.createSave).not.toHaveBeenCalled()
      expect(tab.upload.step.kind).toBe('asking')
    },
  )

  it.each([failing('unavailable'), failing('rate_limited', { reason: 'capacity_check' })])(
    'lets the upload go ahead when the answer is no refusal of room',
    async (error) => {
      await isAsking(await blockedBy(error))
    },
  )

  it('asks about the save as stored, and ignores an answer that comes after the prompt closed', async () => {
    const account = scriptedStore()
    holds(account, [])
    let answer!: () => void
    vi.mocked(account.checkCapacity).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const tab = await withSave(undefined, { account })
    await until(() => expect(account.checkCapacity).toHaveBeenCalled())
    expect(tab.upload.step).toEqual({ kind: 'asking', room: 'checking' })
    expect(vi.mocked(account.checkCapacity).mock.calls[0][0].save.id).toBe(tab.bundle.save.id)

    tab.upload.accept()
    tab.upload.dismiss()
    answer()
    await aMoment()

    expect(tab.upload.step.kind).toBe('idle')
    expect(account.createSave).not.toHaveBeenCalled()
  })
})

describe('an upload that lands', () => {
  it('sends the stored save under fresh ids, deletes it here and opens the account’s', async () => {
    const tab = await withSave(fullSave())
    await isAsking(tab)

    tab.upload.accept()
    expect(tab.upload.step).toEqual({
      kind: 'sending',
      name: tab.bundle.save.name,
      resuming: false,
      stillTrying: false,
    })
    await landed(tab)

    const [[document, , backOff]] = sentTo(tab.account)
    expect(backOff).toEqual([])
    expect(validateSave(document).ok).toBe(true)
    expect(document.save.id).not.toBe(tab.bundle.save.id)
    expect(document.players.map((p) => p.name)).toEqual(tab.bundle.players.map((p) => p.name))
    expect(await isLocal(tab, tab.bundle)).toBe(false)
    expect(await tab.local.pendingUpload()).toBeNull()
    expect(tab.save.current?.document.save.id).toBe(document.save.id)
    expect(tab.account.setActiveSave).toHaveBeenCalledWith(document.save.id)
    expect(tab.upload.uploaded).toBe(tab.bundle.save.name)
    expect(tab.upload.offered).toBe(false)
  })

  it('stores queued edits first, and refuses any made while it sends', async () => {
    const tab = await withSave()
    await isAsking(tab)
    let answer!: () => void
    const land = vi.mocked(tab.account.createSave).getMockImplementation()!
    vi.mocked(tab.account.createSave).mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return land(...args)
    })
    const signing = (name: string) =>
      tab.save.edit([{ op: 'create', entity: 'player', row: player(tab.bundle.clubs[0].id, name) }])
    expect(signing('Signed Just Before')).toEqual({ ok: true })

    tab.upload.accept()
    await calls(tab.account, 1)

    expect(signing('Signed Too Late')).toEqual({ ok: false, reason: 'reloading' })
    // Neither closes it, nor starts another.
    tab.upload.dismiss()
    tab.upload.ask()
    tab.upload.accept()
    expect(tab.upload.step.kind).toBe('sending')
    expect(tab.upload.showing).toBe(true)
    // What a retry would need was kept before anything was sent.
    expect(await tab.local.pendingUpload()).toMatchObject({
      user_id: USER,
      save_id: tab.bundle.save.id,
      batch_id: sentTo(tab.account)[0][1],
    })
    answer()
    await landed(tab)

    expect(sentTo(tab.account)).toHaveLength(1)
    const names = tab.save.current!.document.players.map((p) => p.name)
    expect(names).toContain('Signed Just Before')
    expect(names).not.toContain('Signed Too Late')
  })

  it('takes the next free number when the account has a save of that name', async () => {
    const account = scriptedStore()
    holds(account, [named('Road to Europe'), named('road to europe (2)')])
    const tab = await withSave(undefined, { account })
    await isAsking(tab)

    tab.upload.accept()
    await landed(tab)

    expect(sentTo(account)[0][0].save.name).toBe('Road to Europe (3)')
    expect(tab.upload.uploaded).toBe('Road to Europe (3)')
  })
})

describe('retrying', () => {
  it('waits 1, 3 and 9 seconds, sending the same document under the same key', async () => {
    const tab = await withSave()
    vi.mocked(tab.account.createSave).mockRejectedValue(failing('unavailable'))
    await isAsking(tab)
    tab.upload.accept()

    for (const [index, wait] of [1_000, 3_000, 9_000].entries()) {
      await calls(tab.account, index + 1)
      await until(() => expect(vi.getTimerCount()).toBe(1))
      expect(tab.upload.step).toMatchObject({ kind: 'sending', stillTrying: true })
      vi.advanceTimersByTime(wait - 1)
      await aMoment()
      expect(sentTo(tab.account)).toHaveLength(index + 1)
      vi.advanceTimersByTime(1)
    }
    await failed(tab)

    expect(tab.upload.step).toEqual({
      kind: 'failed',
      failure: { title: 'Couldn’t reach the server', next: 'retry' },
    })
    expect(tab.upload.showing).toBe(true)
    const [first, ...rest] = sentTo(tab.account)
    expect(rest).toEqual([first, first, first])
    expect(await isLocal(tab, tab.bundle)).toBe(true)
    // The user may carry on here.
    expect(tab.save.reloading).toBe(false)
  })

  it('waits as long for the first answer from the account as for any other', async () => {
    const tab = await withSave()
    vi.mocked(tab.account.listSaves).mockRejectedValue(failing('unavailable'))
    await isAsking(tab)
    vi.mocked(tab.account.listSaves).mockClear()
    tab.upload.accept()

    for (const [index, wait] of [1_000, 3_000, 9_000].entries()) {
      await until(() => expect(tab.account.listSaves).toHaveBeenCalledTimes(index + 1))
      await until(() => expect(vi.getTimerCount()).toBe(1))
      expect(tab.upload.step).toMatchObject({ kind: 'sending', stillTrying: true })
      vi.advanceTimersByTime(wait)
    }
    await failed(tab)

    expect(tab.account.listSaves).toHaveBeenLastCalledWith([])
    expect(tab.account.createSave).not.toHaveBeenCalled()
    expect(await tab.local.pendingUpload()).toBeNull()
  })

  it('sends the same document on Try again, though another save has taken its name since', async () => {
    const account = scriptedStore()
    holds(account, [named('Road to Europe')])
    const land = vi.mocked(account.createSave).getMockImplementation()!
    vi.mocked(account.createSave).mockRejectedValue(failing('unavailable'))
    const tab = await withSave(undefined, { account })
    await isAsking(tab)
    tab.upload.accept()
    await runOut(tab)
    await failed(tab)
    const [first] = sentTo(account)
    expect(first[0].save.name).toBe('Road to Europe (2)')

    await land(named('Road to Europe (2)'), id())
    vi.mocked(account.createSave).mockImplementation(land)
    tab.upload.accept()
    await landed(tab)

    expect(sentTo(account).at(-1)).toEqual(first)
    expect(tab.upload.uploaded).toBe('Road to Europe (2)')
  })

  it('leaves the failure on Close, and keeps the save', async () => {
    const tab = await withSave()
    vi.mocked(tab.account.createSave).mockRejectedValue(failing('unauthenticated'))
    await isAsking(tab)
    tab.upload.accept()
    await failed(tab)

    tab.upload.dismiss()

    expect(tab.upload.showing).toBe(false)
    expect(await isLocal(tab, tab.bundle)).toBe(true)
    expect(await tab.local.uploadDeclined(USER)).toBe(false)
  })
})

describe('a refusal', () => {
  const refusedBy = async (error: unknown) => {
    const tab = await withSave()
    await isAsking(tab)
    vi.mocked(tab.account.createSave).mockRejectedValue(error)
    tab.upload.accept()
    await until(() => expect(tab.upload.step.kind).not.toBe('sending'))
    expect(sentTo(tab.account)).toHaveLength(1)
    expect(await isLocal(tab, tab.bundle)).toBe(true)
    return tab
  }

  it.each([
    [
      failing('full', { reason: 'save_count' }),
      {
        title: 'Your account already holds three saves',
        text: 'Delete one to upload this.',
        next: null,
      },
    ],
    [
      new Error('the API refused as key_reused'),
      { title: 'Something went wrong with the upload', next: 'retry' },
    ],
  ])('is never retried, and forgets the upload: %s', async (error, failure) => {
    const tab = await refusedBy(error)

    expect(tab.upload.step).toEqual({ kind: 'failed', failure })
    expect(await tab.local.pendingUpload()).toBeNull()
  })

  it('has no button to press again when the account is full', async () => {
    const tab = await refusedBy(failing('full', { reason: 'bytes' }))
    tab.upload.accept()

    expect(tab.upload.step.kind).toBe('failed')
  })

  it('lists what was wrong with the save, and forgets the upload', async () => {
    const tab = await withSave()
    await isAsking(tab)
    const rejections: Rejection[] = [
      { entity: 'player', id: id(), path: ['age'], code: 'too_small', message: 'Too young' },
    ] as unknown as Rejection[]
    vi.mocked(tab.account.createSave).mockResolvedValue({
      outcome: 'invalid',
      batch_id: id(),
      rejections,
    })
    tab.upload.accept()
    await failed(tab)

    expect(tab.upload.step).toMatchObject({ failure: { rejections, next: null } })
    expect(await tab.local.pendingUpload()).toBeNull()
    expect(await isLocal(tab, tab.bundle)).toBe(true)
  })

  it('leaves the overlay to say the app is outdated, and forgets the upload', async () => {
    const tab = await refusedBy(failing('outdated'))

    expect(tab.save.status).toBe('outdated')
    expect(tab.upload.step.kind).toBe('idle')
    expect(await tab.local.pendingUpload()).toBeNull()
  })

  it('stops the upload even when it can’t be forgotten', async () => {
    const tab = await withSave()
    await isAsking(tab)
    vi.spyOn(tab.local, 'clearPendingUpload').mockRejectedValue(failing('unavailable'))
    vi.mocked(tab.account.createSave).mockRejectedValue(failing('full', { reason: 'bytes' }))
    tab.upload.accept()
    await failed(tab)

    expect(tab.upload.step).toMatchObject({
      failure: { title: 'There isn’t room for this save' },
    })
  })

  it('keeps the upload while it is limited, which says when to try again', async () => {
    const tab = await refusedBy(failing('rate_limited', { reason: 'create_save', retryAfter: 60 }))

    expect(tab.upload.step).toMatchObject({
      failure: { title: 'You’ve started too many saves today', next: 'retry' },
    })
    expect(await tab.local.pendingUpload()).not.toBeNull()
  })

  it('asks for a sign-in when the session is over, and keeps the upload', async () => {
    const tab = await refusedBy(failing('unauthenticated'))
    tab.session.status = { kind: 'signed-out' }

    expect(tab.upload.step).toEqual({
      kind: 'failed',
      failure: { title: 'Sign in again to upload', next: 'sign-in' },
    })
    expect(tab.upload.showing).toBe(true)
    expect(await tab.local.pendingUpload()).not.toBeNull()
    tab.upload.accept()
    expect(tab.session.signIn).toHaveBeenCalledWith(location.pathname)
  })

  it('asks for a sign-in when the session ended while a failure was showing', async () => {
    const tab = await refusedBy(new Error('a bug'))
    tab.session.status = { kind: 'signed-out' }
    tab.upload.accept()

    expect(tab.upload.step).toMatchObject({ failure: { next: 'sign-in' } })
    expect(sentTo(tab.account)).toHaveLength(1)
  })

  it('waits for changes that can’t be stored in this browser', async () => {
    const tab = await withSave()
    await isAsking(tab)
    vi.spyOn(tab.local, 'applyBatch').mockRejectedValue(failing('unavailable'))
    tab.save.edit([
      { op: 'create', entity: 'player', row: player(tab.bundle.clubs[0].id, 'Unstored') },
    ])
    tab.upload.accept()
    await failed(tab)

    expect(tab.upload.step).toMatchObject({
      failure: { title: 'Your last changes haven’t been saved yet', next: 'retry' },
    })
    expect(tab.account.createSave).not.toHaveBeenCalled()
  })
})

describe('an upload that was interrupted', () => {
  /** A visit that sent the save, heard nothing, and closed. */
  const interrupted = async (arrives: boolean) => {
    const account = scriptedStore()
    holds(account, [])
    const land = vi.mocked(account.createSave).getMockImplementation()!
    vi.mocked(account.createSave).mockImplementation(async (...args) => {
      if (arrives && sentTo(account).length === 1) {
        await land(...args)
      }
      throw failing('unavailable')
    })
    const tab = await withSave(undefined, { account })
    await isAsking(tab)
    tab.upload.accept()
    await runOut(tab)
    await failed(tab)
    const [first] = sentTo(account)
    vi.mocked(account.createSave).mockClear()
    return { ...tab, land, first }
  }
  const conflict = (batch_id: string) =>
    ({ outcome: 'conflict', batch_id, revision: 0, rows: [] }) as const

  it('is finished at boot, with the same document and key', async () => {
    const { account, land, first, name, bundle } = await interrupted(false)
    let answer!: () => void
    vi.mocked(account.createSave).mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return land(...args)
    })

    const tab = await visit(name, { account, status: { kind: 'restoring' } })
    await aMoment()
    expect(account.createSave).not.toHaveBeenCalled()
    tab.session.status = signedIn()
    await calls(account, 1)
    expect(tab.upload.step).toMatchObject({ kind: 'sending', resuming: true })
    answer()
    await landed(tab)

    expect(sentTo(account)).toEqual([first])
    expect(await isLocal(tab, bundle)).toBe(false)
  })

  it('counts “already exists” as landed when the save is unchanged', async () => {
    const { account, first, name, bundle } = await interrupted(true)
    vi.mocked(account.createSave).mockResolvedValue(conflict(first[1]))

    const tab = await visit(name, { account })
    await landed(tab)

    expect(sentTo(account)).toEqual([first])
    expect(await isLocal(tab, bundle)).toBe(false)
    expect(tab.save.current?.document.save.id).toBe(first[0].save.id)
  })

  it.each(['conflict', 'applied'] as const)(
    'keeps the save when the answer is %s but the account no longer has it',
    async (outcome) => {
      const { account, first, name, bundle } = await interrupted(false)
      vi.mocked(account.createSave).mockResolvedValueOnce(
        outcome === 'conflict'
          ? conflict(first[1])
          : { outcome, batch_id: first[1], revision: 0, versions: [] },
      )

      const tab = await visit(name, { account })
      await failed(tab)

      expect(tab.upload.step).toMatchObject({ failure: { next: 'retry' } })
      expect(await isLocal(tab, bundle)).toBe(true)
      expect(await tab.local.pendingUpload()).toBeNull()
    },
  )

  it('asks again about a save edited since, then sends it under fresh ids and a new key', async () => {
    const { account, land, first, save, upload, name, bundle } = await interrupted(true)
    upload.dismiss()
    const row = player(bundle.clubs[0].id, 'Signed Since')
    save.edit([{ op: 'create', entity: 'player', row }])
    await save.settled()
    vi.mocked(account.createSave).mockImplementation(land)

    const tab = await visit(name, { account })
    // It may have an undo to lose by now, which only the prompt says.
    await isAsking(tab)
    expect(account.createSave).not.toHaveBeenCalled()
    tab.upload.accept()
    await landed(tab)

    const [[document, batchId]] = sentTo(account)
    expect(batchId).not.toBe(first[1])
    expect(document.save.id).not.toBe(first[0].save.id)
    // The older copy landed, so this one goes in beside it.
    expect(document.save.name).toBe('Road to Europe (2)')
    expect(tab.save.current!.document.players.map((p) => p.name)).toContain('Signed Since')
    expect(await account.listSaves()).toHaveLength(2)
  })

  it('asks again when the edit was still being stored', async () => {
    const { save, upload, bundle, account } = await interrupted(false)
    upload.dismiss()
    save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    upload.ask()

    await isAsking({ upload })
    expect(account.createSave).not.toHaveBeenCalled()
  })

  it('is left for its own user when another signs in, who is asked', async () => {
    const { account, land, name, first } = await interrupted(false)

    const tab = await visit(name, { account, status: signedIn('kp_alex') })
    await isAsking(tab)

    expect(account.createSave).not.toHaveBeenCalled()
    expect(await tab.local.pendingUpload()).toMatchObject({ user_id: USER, batch_id: first[1] })

    // Their own upload never borrows the other's ids.
    vi.mocked(account.createSave).mockImplementation(land)
    tab.upload.accept()
    await landed(tab)
    const [[document, batchId]] = sentTo(account)
    expect(batchId).not.toBe(first[1])
    expect(document.save.id).not.toBe(first[0].save.id)
  })
})

describe('this browser’s storage failing', () => {
  it.each(['pendingUpload', 'keepPendingUpload', 'deleteSave'] as const)(
    'is not blamed on the server, and Try again finishes: %s',
    async (method) => {
      const tab = await withSave()
      await isAsking(tab)
      const broken = vi.spyOn(tab.local, method).mockRejectedValue(failing('unavailable'))
      tab.upload.accept()
      await failed(tab)

      expect(tab.upload.step).toEqual({
        kind: 'failed',
        failure: { title: 'Couldn’t use this browser’s storage', next: 'retry' },
      })
      expect(await isLocal(tab, tab.bundle)).toBe(true)
      broken.mockRestore()
      tab.upload.accept()
      await landed(tab)
      // However often it was sent, it was the one request.
      expect(new Set(sentTo(tab.account).map(([, batchId]) => batchId)).size).toBe(1)
    },
  )

  it('leaves the overlay to say a newer build has it', async () => {
    const tab = await withSave()
    await isAsking(tab)
    vi.spyOn(tab.local, 'loadSave').mockRejectedValue(failing('outdated'))
    tab.upload.accept()
    await until(() => expect(tab.upload.step.kind).toBe('idle'))

    expect(tab.save.status).toBe('outdated')
    expect(tab.account.createSave).not.toHaveBeenCalled()
  })
})

describe('another tab', () => {
  it('uploading at the same moment sends the same thing, so the account gets one', async () => {
    const first = await withSave()
    const second = await visit(first.name, { account: first.account })
    await isAsking(first)
    await isAsking(second)
    // Both have looked for a record, and found none, before either keeps one.
    const list = vi.mocked(first.account.listSaves).getMockImplementation()!
    let waiting = 0
    let release!: () => void
    const both = new Promise<void>((resolve) => (release = resolve))
    vi.mocked(first.account.listSaves).mockImplementation(async () => {
      if (++waiting === 2) {
        release()
      }
      await both
      return list()
    })

    first.upload.accept()
    second.upload.accept()
    await until(() => expect(sentTo(first.account)).toHaveLength(2))

    const [one, other] = sentTo(first.account)
    expect(other).toEqual(one)
  })

  it('that changes the save before it is deleted keeps it, change and all', async () => {
    const tab = await withSave()
    await isAsking(tab)
    const land = vi.mocked(tab.account.createSave).getMockImplementation()!
    const other = await visit(tab.name, { status: { kind: 'signed-out' } })
    vi.mocked(tab.account.createSave).mockImplementationOnce(async (...args) => {
      const row = player(tab.bundle.clubs[0].id, 'Signed Elsewhere')
      other.save.edit([{ op: 'create', entity: 'player', row }])
      await other.save.settled()
      return land(...args)
    })

    tab.upload.accept()
    await failed(tab)

    expect(tab.upload.step).toMatchObject({
      failure: { title: 'This save changed in another tab', next: 'ask' },
    })
    const names = () => tab.save.current!.document.players.map((p) => p.name)
    await until(() => expect(names()).toContain('Signed Elsewhere'))
    expect(tab.save.mode).toBe('local')

    tab.upload.accept()
    await isAsking(tab)
    tab.upload.accept()
    await landed(tab)

    const [first, second] = sentTo(tab.account)
    expect(second[1]).not.toBe(first[1])
    expect(second[0].save.id).not.toBe(first[0].save.id)
    expect(names()).toContain('Signed Elsewhere')
  })

  it('that advances the season meanwhile leaves an undo, which Try again asks about first', async () => {
    const tab = await withSave()
    await isAsking(tab)
    const land = vi.mocked(tab.account.createSave).getMockImplementation()!
    vi.mocked(tab.account.createSave).mockImplementationOnce(async (...args) => {
      await takeSeasonSnapshot(tab.local, tab.bundle.save.id, tab.bundle.clubs[0], 2027)
      return land(...args)
    })
    tab.upload.accept()
    await failed(tab)

    tab.upload.accept()
    await isAsking(tab)
    // The prompt names the undo from this.
    expect(tab.save.snapshot).not.toBeNull()
    expect(sentTo(tab.account)).toHaveLength(1)
  })

  it('that changes the save, and a session that then ends, asks for a sign-in', async () => {
    const tab = await withSave()
    await isAsking(tab)
    vi.spyOn(tab.local, 'deleteSave').mockResolvedValue({ outcome: 'conflict', revision: 1 })
    tab.upload.accept()
    await failed(tab)
    tab.session.status = { kind: 'signed-out' }
    tab.upload.accept()

    expect(tab.upload.step).toMatchObject({ failure: { next: 'sign-in' } })
  })
})
