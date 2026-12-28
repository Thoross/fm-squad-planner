// The upload (ADR 0010): the only module that moves a save from this browser to
// the account. It owns the prompt's state, the retries and `pending-upload`.
import { isStorageError, type LoadedSave, type Rejection } from '@thoross/fm-squad-planner-shared'
import { untrack } from 'svelte'
import { session as appSession, type Session } from '#lib/auth/session.svelte.ts'
import { activeSave, type ActiveSave } from '#lib/save/active-save.svelte.ts'
import { freeName } from '#lib/save/free-name.ts'
import { mintFreshIds } from '#lib/save/fresh-ids.ts'
import { refusalOf, type Refusal } from '#lib/save/refusal.ts'
import { isUploadOf, type LocalStore, type PendingUpload } from './local.ts'

/** The wait before each retry of an upload the server didn't answer (ADR 0010 §4). */
const RETRY_MS = [1_000, 3_000, 9_000]

/** Why an upload stopped. The dialog ends every one with "Your save is still in this browser." */
export interface UploadFailure {
  readonly title: string
  readonly text?: string
  /** What the account found wrong with the save, row by row. */
  readonly rejections?: readonly Rejection[]
  /**
   * What the main button does: `accept` sends again, opens the prompt again, or
   * leaves to sign in. `null` leaves only Close.
   */
  readonly next: 'retry' | 'ask' | 'sign-in' | null
}

export type UploadStep =
  | { readonly kind: 'idle' }
  /** `room` is the account's answer to `checkCapacity`, or its refusal. */
  | { readonly kind: 'asking'; readonly room: 'checking' | 'yes' | Refusal }
  | {
      readonly kind: 'sending'
      readonly name: string
      /** It began in an earlier visit: *Finishing your upload…* */
      readonly resuming: boolean
      readonly stillTrying: boolean
    }
  | { readonly kind: 'failed'; readonly failure: UploadFailure }

export interface UploadOptions {
  readonly save?: ActiveSave
  readonly session?: Pick<Session, 'status' | 'signIn'>
}

const SIGN_IN: UploadFailure = { title: 'Sign in again to upload', next: 'sign-in' }

const UNSAVED: UploadFailure = {
  title: 'Your last changes haven’t been saved yet',
  text: 'They have to be saved in this browser before the save can be uploaded.',
  next: 'retry',
}

/** This browser's storage failed, and not the account. */
class BrowserFailed extends Error {}

const inBrowser = <T>(work: Promise<T>): Promise<T> =>
  work.catch((cause: unknown) => {
    throw isStorageError(cause) && cause.kind === 'outdated'
      ? cause
      : new BrowserFailed('this browser’s storage failed', { cause })
  })

/** The account's refusal of the save's size or number, or `null` for any other error. */
const noRoom = (error: unknown): Refusal | null => {
  if (!isStorageError(error) || error.kind !== 'full') {
    return null
  }
  const refusal = refusalOf(error)
  return error.reason === 'save_count'
    ? { title: refusal!.title, text: 'Delete one to upload this.' }
    : refusal
}

const failureOf = (error: unknown): UploadFailure => {
  if (error instanceof BrowserFailed) {
    return { title: 'Couldn’t use this browser’s storage', next: 'retry' }
  }
  const kind = isStorageError(error) ? error.kind : null
  if (kind === 'unauthenticated') {
    return SIGN_IN
  }
  if (kind === 'unavailable') {
    return { title: 'Couldn’t reach the server', next: 'retry' }
  }
  const full = noRoom(error)
  if (full !== null) {
    return { ...full, next: null }
  }
  return {
    ...(refusalOf(error) ?? { title: 'Something went wrong with the upload' }),
    next: 'retry',
  }
}

export class Upload {
  step: UploadStep = $state.raw({ kind: 'idle' })
  /** The name the last upload took in the account, for its toast. `null` once dismissed. */
  uploaded: string | null = $state(null)
  readonly #save: ActiveSave
  readonly #session: Pick<Session, 'status' | 'signIn'>
  /** Whose session has had its one offer. */
  #met: string | null = null

  constructor({ save = activeSave, session = appSession }: UploadOptions = {}) {
    this.#save = save
    this.#session = session
  }

  readonly #onlyHere: boolean = $derived.by(
    () => this.#save.mode === 'local' && this.#save.current !== null,
  )

  /** Someone is signed in and the open save is only in this browser: the bar and the menu offer Upload. */
  readonly offered: boolean = $derived.by(
    () => this.#userId !== null && this.#save.status === 'ready' && this.#onlyHere,
  )

  /** Whether the dialog is open. */
  readonly showing: boolean = $derived.by(() => {
    switch (this.step.kind) {
      case 'idle':
        return false
      case 'asking':
        return this.offered
      case 'sending':
        return true
      case 'failed':
        // Another tab may have uploaded it since.
        return this.#onlyHere
    }
  })

  get #userId(): string | null {
    const { status } = this.#session
    return status.kind === 'signed-in' ? status.userId : null
  }

  /** Offer or resume an upload as a session starts. The root layout runs it in an `$effect`. */
  follow(): void {
    const userId = this.#userId
    const { status } = this.#save
    if (userId !== null && (status === 'booting' || status === 'checking')) {
      return
    }
    if (userId !== this.#met) {
      this.#met = userId
      if (this.offered) {
        untrack(() => void this.#offer(false))
      }
    }
  }

  /** *Upload* from the bar, the menu or `/saves`: opens the prompt, whatever was declined. */
  ask(): void {
    if (this.offered && this.step.kind !== 'sending') {
      this.step = { kind: 'idle' }
      void this.#offer(true)
    }
  }

  /** The dialog's main button: Upload, Try again or Sign in. */
  accept(): void {
    const { step } = this
    if (step.kind === 'asking' && step.room === 'yes') {
      void this.#run(false)
    } else if (step.kind === 'failed') {
      const { next } = step.failure
      if (next === 'sign-in') {
        void this.#session.signIn(location.pathname)
      } else if (next === 'ask' && this.offered) {
        this.ask()
      } else if (next !== null) {
        // With nobody signed in by now, it says so.
        void this.#run(false)
      }
    }
  }

  /** The dialog's other button, or Escape: Keep in this browser, or Close. Ignored while sending. */
  dismiss(): void {
    if (this.step.kind === 'sending') {
      return
    }
    if (this.step.kind === 'asking' && this.offered) {
      // Unstored, it only means being asked again next time.
      this.#save.browser!.declineUpload(this.#userId!).catch(() => {})
    }
    this.step = { kind: 'idle' }
  }

  async #offer(asked: boolean): Promise<void> {
    const userId = this.#userId!
    const local = this.#save.browser!
    // The record names the revision it was for, so queued edits count as changes.
    await this.#save.settled()
    const pending = await local.pendingUpload().catch(() => null)
    const declined = !asked && (await local.uploadDeclined(userId).catch(() => false))
    if (!this.offered || this.step.kind !== 'idle') {
      return
    }
    const { document, revision } = this.#save.current!
    // A save changed since is asked about again: it may have an undo to lose by now.
    if (isUploadOf(pending, { user_id: userId, save_id: document.save.id, revision })) {
      await this.#run(true)
    } else if (!declined) {
      await this.#prompt()
    }
  }

  async #prompt(): Promise<void> {
    const checking: UploadStep = { kind: 'asking', room: 'checking' }
    this.step = checking
    let room: 'yes' | Refusal = 'yes'
    try {
      await this.#save.account.checkCapacity(await this.#save.settledDocument())
    } catch (error) {
      // Only a full account is a no. Anything else, the upload itself will say.
      room = noRoom(error) ?? 'yes'
    }
    if (this.step === checking) {
      this.step = { kind: 'asking', room }
    }
  }

  async #run(resuming: boolean): Promise<void> {
    const userId = this.#userId
    if (userId === null) {
      this.step = { kind: 'failed', failure: SIGN_IN }
      return
    }
    const { name } = this.#save.current!.document.save
    this.step = { kind: 'sending', name, resuming, stillTrying: false }
    let ended: 'uploaded' | UploadFailure
    try {
      ended =
        (await this.#save.lend((local, saveId) => this.#move(local, saveId, userId))) ?? UNSAVED
    } catch (error) {
      if (isStorageError(error) && error.kind === 'outdated') {
        // The overlay says it.
        this.#save.status = 'outdated'
        this.step = { kind: 'idle' }
        return
      }
      ended = failureOf(error)
    }
    if (ended === 'uploaded') {
      this.step = { kind: 'idle' }
      return
    }
    // It may have failed because another tab changed the save, or moved it. First,
    // so that Try again asks about the save as it is now.
    await this.#save.checkCurrent()
    this.step = { kind: 'failed', failure: ended }
  }

  /** The upload, over a save nothing else writes to meanwhile. */
  async #move(
    local: LocalStore,
    saveId: string,
    userId: string,
  ): Promise<'uploaded' | UploadFailure> {
    const loaded = await inBrowser(local.loadSave(saveId))
    const sent = await this.#retrying(local, () => this.#send(local, loaded, userId))
    if ('next' in sent) {
      await forget(local)
      return sent
    }
    const deleted = await inBrowser(local.deleteSave(saveId, loaded.revision))
    if (deleted.outcome === 'conflict') {
      return {
        title: 'This save changed in another tab',
        text: 'Your account has it as it was before that. Try again to upload the latest version beside it.',
        // The change may have left an undo, which only the prompt mentions.
        next: 'ask',
      }
    }
    await this.#save.openUploaded(sent.id)
    this.uploaded = sent.name
    return 'uploaded'
  }

  /** Put the save in the account, and see it there. Safe to repeat: the record makes it the same request. */
  async #send(
    local: LocalStore,
    loaded: LoadedSave,
    userId: string,
  ): Promise<{ readonly id: string; readonly name: string } | UploadFailure> {
    const { account } = this.#save
    const pending = await this.#pending(local, loaded, userId)
    const ids = pending.fresh_ids.values()
    const document = mintFreshIds(loaded.document, () => ids.next().value!)
    document.save.name = pending.name

    const result = await account.createSave(document, pending.batch_id, [])
    if (result.outcome === 'invalid') {
      return {
        title: 'Your account couldn’t take this save',
        rejections: result.rejections,
        next: null,
      }
    }
    // `applied` can repeat an answer from before the save was deleted on another
    // device, so only the list shows it is there. A conflict means these ids are
    // taken, and nothing else was ever sent with them.
    if (!(await account.listSaves([])).some((save) => save.id === document.save.id)) {
      return {
        title: 'The uploaded save is no longer in your account',
        text: 'It may have been deleted on another device. Try again to upload it once more.',
        next: 'retry',
      }
    }
    return document.save
  }

  /**
   * The record of this upload, kept before anything is sent. One is reused only
   * for the very document it was made for. Any other gets new ids, so an answer
   * about these can never be about an older version of the save.
   */
  async #pending(
    local: LocalStore,
    { document, revision }: LoadedSave,
    userId: string,
  ): Promise<PendingUpload> {
    const upload = { user_id: userId, save_id: document.save.id, revision }
    const kept = await inBrowser(local.pendingUpload())
    if (isUploadOf(kept, upload)) {
      return kept
    }
    const taken = (await this.#save.account.listSaves([])).map((save) => save.name)
    const fresh_ids: string[] = []
    mintFreshIds(document, () => {
      const id = crypto.randomUUID()
      fresh_ids.push(id)
      return id
    })
    return inBrowser(
      local.keepPendingUpload({
        ...upload,
        batch_id: crypto.randomUUID(),
        name: freeName(document.save.name, taken),
        fresh_ids,
      }),
    )
  }

  async #retrying<T>(local: LocalStore, attempt: () => Promise<T>): Promise<T> {
    for (let retries = 0; ; retries++) {
      try {
        return await attempt()
      } catch (error) {
        if (error instanceof BrowserFailed) {
          throw error
        }
        const kind = isStorageError(error) ? error.kind : null
        if (kind === 'unavailable' && retries < RETRY_MS.length) {
          this.step = { ...(this.step as Sending), stillTrying: true }
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS[retries]))
          continue
        }
        if (kind === null || kind === 'full' || kind === 'outdated') {
          await forget(local)
        }
        throw error
      }
    }
  }
}

type Sending = Extract<UploadStep, { kind: 'sending' }>

/** A record that outlives its refusal is sent again at the next boot, and refused again. */
const forget = (local: LocalStore): Promise<void> => local.clearPendingUpload().catch(() => {})

/** The one upload. */
export const upload = new Upload()
