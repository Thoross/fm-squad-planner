// Signing out (ADR 0010 §6, ADR 0025 §8): store what is unsent, or ask about
// losing it, then clear the account from this tab and leave for Kinde's logout.
import { goto } from '$app/navigation'
import { resolve } from '$app/paths'
import { session } from '#lib/auth/session.svelte.ts'
import { importReview } from '#lib/import/import-review.svelte.ts'
import type { ActiveSave } from '#lib/save/active-save.svelte.ts'

export type SignOutStep =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saving' }
  | { readonly kind: 'unsent'; readonly count: number }

export const unsentText = (count: number): string =>
  count === 1
    ? '1 change hasn’t reached your account and will be lost.'
    : `${count} changes haven’t reached your account and will be lost.`

/** Whether the session ended by itself over an account save (ADR 0025 §7). */
export const endedOver = (save: ActiveSave): boolean =>
  session.expired && save.mode === 'account' && save.current !== null

/** Before the account's save goes, since an account page left without one sends the visitor to sign in. */
export const goHome = (): Promise<void> => goto(resolve('/(app)'))

export class SignOut {
  step: SignOutStep = $state.raw({ kind: 'idle' })
  #save: ActiveSave | null = null

  async start(save: ActiveSave): Promise<void> {
    this.#save = save
    if (save.mode !== 'account') {
      // The browser's save stays as it is.
      await save.settled()
      return this.leave()
    }
    this.step = { kind: 'saving' }
    // So that a notice after the drain is about a change the drain sent.
    save.dismissNotSaved()
    const drained = await save.drain()
    if (session.expired) {
      // *You've been signed out* takes over.
      this.close()
      return
    }
    if (save.notSaved !== null && save.current !== null) {
      // The account refused a change, so it is gone. Stay, where the notice says so.
      this.close()
      return
    }
    if (!drained) {
      this.step = { kind: 'unsent', count: save.unsent }
      return
    }
    await this.leave()
  }

  /** Take the dialog away, as *Stay signed in* does. */
  close(): void {
    this.step = { kind: 'idle' }
  }

  /** Go, with whatever is still unsent lost: *Sign out anyway*. */
  async leave(): Promise<void> {
    const save = this.#save!
    if (importReview.guarded) {
      // The import page's question takes its place.
      this.close()
    }
    // The dialog stays up meanwhile, so nothing can be edited unsaved.
    await goHome()
    if (importReview.guarded) {
      // The import page stopped that to ask about its review.
      importReview.onDiscard = () => this.leave()
      return
    }
    this.close()
    await session.signOut(save.mode === 'account' ? () => save.continueWithoutAccount() : undefined)
  }
}

/** The one sign-out. */
export const signOut = new SignOut()
