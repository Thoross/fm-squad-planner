// The unsent changes this browser keeps past the end of a session (ADR 0025
// §4), as the active save and the notices see them. The browser's storage holds
// the list; this holds a copy of it, and what the user has been told.
import { SvelteSet } from 'svelte/reactivity'
import { session } from '#lib/auth/session.svelte.ts'
import type { LocalStore, PendingWrites } from '#lib/storage/local.ts'

export class KeptChanges {
  /** Saves deleted on another device while changes to them waited, by name, until dismissed. */
  deleted: readonly string[] = $state.raw([])
  /** This tab's session ended with changes unsent, and they are stored. */
  stored = $state(false)
  #all: readonly PendingWrites[] = $state.raw([])
  /** Saves whose notice was dismissed. It returns on the next page load. */
  readonly #dismissed = new SvelteSet<string>()
  /** Done with, even if the browser's storage would not let go of them. */
  // Nothing reacts to it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  readonly #dropped = new Set<string>()
  readonly #openLocal: () => Promise<LocalStore>
  /** Reads and writes go one at a time, so the copy is never behind. */
  #last: Promise<unknown> = Promise.resolve()

  constructor(openLocal: () => Promise<LocalStore>) {
    this.#openLocal = openLocal
  }

  /** The saves the signed-in user has changes waiting for, one row each, by the save's latest name. */
  readonly waiting = $derived.by((): readonly { id: string; name: string }[] => {
    const { status } = session
    if (status.kind !== 'signed-in') {
      return []
    }
    // Made and read in one go.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const names = new Map(
      this.#all.filter((s) => s.user_id === status.userId).map((s) => [s.save_id, s.save_name]),
    )
    return [...names]
      .map(([id, name]) => ({ id, name }))
      .filter(({ id }) => !this.#dismissed.has(id))
  })

  dismiss(saveId: string): void {
    this.#dismissed.add(saveId)
  }

  dismissDeleted(name: string): void {
    this.deleted = this.deleted.filter((other) => other !== name)
  }

  /** Read the list again. When it can't be read, nothing is known to wait. */
  async load(): Promise<void> {
    await this.#change(async () => {})
  }

  /** The user's oldest stash for the save. */
  async oldest(userId: string, saveId: string): Promise<PendingWrites | undefined> {
    await this.load()
    return this.#all.find((s) => s.user_id === userId && s.save_id === saveId)
  }

  async keep(stash: PendingWrites): Promise<void> {
    this.stored = await this.#change((local) => local.keepPendingWrites(stash))
  }

  async drop(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      this.#dropped.add(id)
    }
    await this.#change((local) => local.dropPendingWrites(ids))
  }

  /**
   * Drop the user's stashes whose save isn't among the account's `saves`: it was
   * deleted on another device. Say so once for each save.
   */
  async reconcile(userId: string, saves: readonly { readonly id: string }[]): Promise<void> {
    await this.load()
    const orphans = this.#all.filter(
      (s) => s.user_id === userId && !saves.some(({ id }) => id === s.save_id),
    )
    if (orphans.length > 0) {
      const names = [...this.deleted, ...orphans.map((s) => s.save_name)]
      this.deleted = names.filter((name, i) => names.indexOf(name) === i)
      await this.drop(orphans.map((s) => s.id))
    }
  }

  /** Drop every stash for a save the user has deleted. */
  async forget(saveId: string): Promise<void> {
    await this.load()
    const ids = this.#all.filter((s) => s.save_id === saveId).map((s) => s.id)
    if (ids.length > 0) {
      await this.drop(ids)
    }
  }

  /** Drop every stash of a user whose account is gone, since nothing could send them. */
  async forgetUser(userId: string): Promise<void> {
    await this.load()
    await this.drop(this.#all.filter((s) => s.user_id === userId).map((s) => s.id))
  }

  /** Resolves once what was asked for has been stored, or has failed. */
  async settled(): Promise<void> {
    await this.#last
  }

  /** Whether `change` was stored. A failure leaves what the browser holds as it was. */
  #change(change: (local: LocalStore) => Promise<void>): Promise<boolean> {
    const result = this.#last.then(async () => {
      let stored = false
      try {
        const local = await this.#openLocal()
        await change(local)
        stored = true
        this.#all = await local.pendingWrites()
      } catch {
        // The copy stands, less what this tab is done with.
      }
      this.#all = this.#all.filter((s) => !this.#dropped.has(s.id))
      return stored
    })
    this.#last = result
    return result
  }
}
