// Deleting the account (ADR 0026 §§7, 8): what the dialog asks and does, and
// what the final screen then says. It outlives `/account`, which goes with the
// session.
import type { SaveSummary } from '@thoross/fm-squad-planner-shared'
import { SvelteMap } from 'svelte/reactivity'
import { session, type SessionStatus } from '#lib/auth/session.svelte.ts'
import { activeSave, type ActiveSave } from '#lib/save/active-save.svelte.ts'
import { downloadFile } from '#lib/save/download.ts'
import { exportSave, type SaveFile } from '#lib/save/save-file.ts'
import { DELETE_WORDS, deleteAccount } from './api.ts'

/** Browsers drop downloads that start together (ADR 0017 §5). */
const BETWEEN_DOWNLOADS_MS = 500

export type DeletionStep =
  | { readonly kind: 'saving' }
  | { readonly kind: 'downloading'; readonly id: string; readonly at: number }
  | { readonly kind: 'deleting' }

export interface DeletionProblem {
  readonly title: string
  readonly text: string
}

/** What the final screen shows. */
export interface Deleted {
  /** The names of the files downloaded first. */
  readonly files: readonly string[]
  /** The save only this browser had, or `none`. */
  readonly browser: 'none' | 'kept' | 'deleting' | 'deleted' | 'failed'
}

/** As the dialog names a save before it has a file. */
export const saveLabel = ({ name, game_label }: SaveSummary): string => `${name}, ${game_label}`

const UNTICK = 'Try again, or untick the box to delete without copies.'

export class AccountDeletion {
  showing = $state(false)
  /** The account's email, or `null` where the token has none. */
  email: string | null = $state(null)
  typed = $state('')
  download = $state(true)
  alsoBrowser = $state(false)
  /** The account's saves, or `null` until they load. */
  saves: readonly SaveSummary[] | null = $state.raw(null)
  /** The save only this browser has. */
  browser: SaveSummary | null = $state.raw(null)
  loadFailed = $state(false)
  step: DeletionStep | null = $state.raw(null)
  problem: DeletionProblem | null = $state.raw(null)
  /** The save whose download failed. */
  failedId: string | null = $state(null)
  /** The name of each file handed to the browser, by its save. */
  readonly sent = new SvelteMap<string, string>()
  /** Set once the account is gone, for the final screen. */
  deleted: Deleted | null = $state.raw(null)

  readonly words: string = $derived(this.email ?? DELETE_WORDS)
  /** What the downloads would hold: a copy of each save about to be deleted. */
  readonly files: readonly SaveSummary[] = $derived([
    ...(this.saves ?? []),
    ...(this.alsoBrowser && this.browser !== null ? [this.browser] : []),
  ])
  readonly #allSent: boolean = $derived(
    this.files.length > 0 && this.files.every(({ id }) => this.sent.has(id)),
  )
  /** The button downloads, rather than deletes. */
  readonly downloads: boolean = $derived(
    this.saves === null || (this.download && this.files.length > 0 && !this.#allSent),
  )
  /** Every copy has been handed to the browser, which can still have blocked one. */
  readonly downloaded: boolean = $derived(this.download && this.#allSent)
  readonly ready: boolean = $derived(
    this.saves !== null &&
      this.step === null &&
      this.typed.trim().toLowerCase() === this.words.toLowerCase(),
  )

  readonly #save: ActiveSave

  constructor(save: ActiveSave = activeSave) {
    this.#save = save
  }

  /** Open the dialog, and load what it is about to delete. */
  start(email: string | null): Promise<void> {
    this.email = email
    this.typed = ''
    this.download = true
    this.alsoBrowser = false
    this.browser = null
    this.problem = null
    this.failedId = null
    this.sent.clear()
    this.showing = true
    return this.load()
  }

  async load(): Promise<void> {
    this.saves = null
    this.loadFailed = false
    try {
      // First, since the account's answer can be that it is already gone, and
      // the final screen says what became of this one.
      this.browser = await this.#save.browserSave()
      this.saves = await this.#save.listSaves()
    } catch {
      this.loadFailed = true
      this.#closeIfExpired()
    }
  }

  /** Cancel, unless something is under way. */
  close(): void {
    if (this.step === null) {
      this.showing = false
    }
  }

  /** The dialog's one button. */
  confirm(): Promise<void> {
    if (!this.ready) {
      return Promise.resolve()
    }
    return this.downloads ? this.#export() : this.#delete()
  }

  /** The browser may have blocked one, so start over. */
  downloadAgain(): Promise<void> {
    this.sent.clear()
    return this.#export()
  }

  /** *You've been signed out* takes over. */
  #closeIfExpired(): boolean {
    if (session.expired) {
      this.step = null
      this.showing = false
    }
    return session.expired
  }

  async #export(): Promise<void> {
    this.problem = null
    this.failedId = null
    this.step = { kind: 'saving' }
    try {
      if (await this.#stored()) {
        await this.#downloadEach()
      }
    } finally {
      this.step = null
    }
  }

  /** Store the open save's changes first, or its copy would be missing them. */
  async #stored(): Promise<boolean> {
    if (!this.files.some(({ id }) => id === this.#save.current?.document.save.id)) {
      return true
    }
    // So that a notice after the drain is about a change the drain sent.
    this.#save.dismissNotSaved()
    const drained = await this.#save.drain()
    if (this.#closeIfExpired()) {
      return false
    }
    if (drained && this.#save.notSaved === null) {
      return true
    }
    const count = this.#save.unsent
    // The account refused them, and they are gone, so there is no count to give.
    const which = drained ? 'Some changes' : count === 1 ? '1 change' : `${count} changes`
    const one = which === '1 change'
    this.problem = {
      title: 'Not deleted',
      text: `${which} ${one ? 'hasn’t' : 'haven’t'} been saved, so your download would be missing ${one ? 'it' : 'them'}. ${UNTICK}`,
    }
    return false
  }

  async #downloadEach(): Promise<void> {
    let first = true
    for (const [index, save] of this.files.entries()) {
      if (this.sent.has(save.id)) {
        continue
      }
      this.step = { kind: 'downloading', id: save.id, at: index + 1 }
      try {
        if (!first) {
          await new Promise((resolve) => setTimeout(resolve, BETWEEN_DOWNLOADS_MS))
        }
        first = false
        const file = await this.#fileOf(save)
        if (file === null) {
          // Deleted elsewhere since the dialog opened, so there is nothing to keep.
          this.saves = this.saves!.filter(({ id }) => id !== save.id)
          continue
        }
        downloadFile(file)
        this.sent.set(save.id, file.name)
      } catch {
        if (!this.#closeIfExpired()) {
          this.failedId = save.id
          this.problem = {
            title: `Couldn’t download ${saveLabel(save)}`,
            text: `Nothing was deleted. ${UNTICK}`,
          }
        }
        return
      }
    }
  }

  async #fileOf({ id }: SaveSummary): Promise<SaveFile | null> {
    if (id === this.browser?.id) {
      return this.#save.toFile()
    }
    const loaded = await this.#save.loadOther(id)
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    return loaded && exportSave(loaded.document, new Date())
  }

  async #delete(): Promise<void> {
    this.problem = null
    this.step = { kind: 'deleting' }
    const alsoBrowser = this.alsoBrowser
    // Any call can be the one to find it gone, with the dialog open or not. A box
    // ticked after this click was never agreed to.
    const ongone = () => {
      this.alsoBrowser &&= alsoBrowser
      void this.#finish()
    }
    if (session.ongone !== null) {
      session.ongone = ongone
    }
    const outcome = await deleteAccount()
    if (outcome === 'deleted') {
      await this.#finish()
      return
    }
    this.step = null
    if (outcome === 'expired') {
      this.showing = false
      return
    }
    if (outcome === 'unconfirmed') {
      session.ongone = ongone
    }
    this.problem =
      outcome === 'refused'
        ? { title: 'Not deleted', text: 'Something went wrong. Try again later.' }
        : { title: 'Couldn’t confirm', text: 'Try again. If it’s already gone, we’ll say so.' }
  }

  async #finish(): Promise<void> {
    // The final screen replaces every page first, or `/account` would see the
    // session go and leave for sign-in.
    this.deleted = {
      files: [...this.sent.values()],
      browser: this.browser === null ? 'none' : this.alsoBrowser ? 'deleting' : 'kept',
    }
    this.showing = false
    this.step = null
    session.ongone = null
    // Only a signed-in user has an account to delete.
    const { userId } = session.status as Extract<SessionStatus, { kind: 'signed-in' }>
    session.forget()
    void this.#save.kept.forgetUser(userId)
    if (this.#save.mode === 'account') {
      await this.#save.continueWithoutAccount()
    } else if (this.deleted.browser === 'deleting') {
      await this.deleteBrowserSave()
    }
  }

  /** Only once the account is gone, so a failed delete never costs this one too. */
  async deleteBrowserSave(): Promise<void> {
    this.deleted = { ...this.deleted!, browser: 'deleting' }
    const { outcome } = await this.#save.deleteOpenSave(this.browser!.id)
    this.deleted = { ...this.deleted, browser: outcome === 'deleted' ? 'deleted' : 'failed' }
  }
}

/** The one deletion. */
export const accountDeletion = new AccountDeletion()
