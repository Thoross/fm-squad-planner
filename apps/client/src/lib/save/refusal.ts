// What the account says when it refuses, worded by the refusal's `reason`
// (server ADRs 0022 §4 and 0023 §7).
import { isStorageError, type StorageErrorDetail } from '@thoross/fm-squad-planner-shared'
import type { ActiveSave } from './active-save.svelte.ts'
import { retryWhen } from './when.ts'

export interface Refusal {
  readonly title: string
  readonly text: string
}

const FULL: Record<string, Refusal> = {
  save_count: {
    title: 'Your account already holds three saves',
    text: 'Delete one to start or import another.',
  },
  bytes: {
    title: 'There isn’t room for this save',
    text: 'It would take your account past 10 MiB, the most it can hold. Delete a save to make room.',
  },
}

const LIMITS: Partial<Record<NonNullable<StorageErrorDetail['reason']>, string>> = {
  requests: 'That was too much at once',
  batches: 'That was too many changes at once',
  batch_store: 'You’ve made too many changes today',
  read_bytes: 'You’ve opened saves too many times today',
  create_save: 'You’ve started too many saves today',
  capacity_check: 'You’ve tried to add a save too many times',
  new_account: 'We can’t open any more new accounts today',
}

/**
 * The refusal in words, or `null` for an error that is none, or that names no
 * reason, as local mode's full storage does.
 */
export const refusalOf = (error: unknown): Refusal | null => {
  if (!isStorageError(error)) {
    return null
  }
  const { kind, reason, scope, retryAfter } = error
  if (kind === 'full') {
    return FULL[reason ?? ''] ?? null
  }
  if (kind !== 'rate_limited') {
    return null
  }
  const again = `Try again ${retryWhen(retryAfter)}.`
  if (reason === 'read_bytes' && scope === 'global') {
    return { title: 'The planner has reached its limit for today', text: again }
  }
  return {
    title: LIMITS[reason ?? 'requests'] ?? 'Your account has reached a limit',
    text: reason === 'new_account' ? `You can still plan in this browser. ${again}` : again,
  }
}

/** A refusal where there is no room for a title. */
export const inOneLine = ({ title, text }: Refusal): string => `${title}. ${text}`

/** The account has no room, and this save, stored by a try whose answer was lost, is part of why. */
export const storedRefusal = (name: string): Refusal => ({
  title: `“${name}” is already in your account`,
  text: 'An earlier try saved it. Go back to Saves to open it.',
})

/** Another save can't open or be added while the open one has changes to store (ADR 0009 §9). */
export const unsavedRefusal = (save: ActiveSave): Refusal => ({
  title: `Changes to “${save.current?.document.save.name}” haven’t been saved yet`,
  text: 'Go back and retry them first.',
})
