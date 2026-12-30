// The selector (ADR 0002 §9): the one place that picks a SaveStore, run at boot
// and after each transition. A local save wins; only without one does it ask
// whether there is a session, and it asks second. In an account, the save with
// unsent changes from an ended session opens ahead of the active one.
import { StorageError, type SaveStore, type SaveSummary } from '@thoross/fm-squad-planner-shared'
import { session as appSession, type Session } from '#lib/auth/session.svelte.ts'
import type { LocalStore, PendingWrites } from './local.ts'

export type Selection = {
  /** The save to open, or null when there is none and setup comes next. */
  readonly saveId: string | null
} & (
  | { readonly mode: 'local'; readonly store: LocalStore }
  | {
      readonly mode: 'account'
      readonly store: SaveStore
      /** Unsent changes picked the save, so it is not marked active yet (ADR 0025 §4). */
      readonly resumes?: boolean
      /** The user's stashes for saves the account no longer has. */
      readonly orphans?: readonly PendingWrites[]
    }
)

/** What the active save asks for each time it runs the selector. */
export interface SelectRequest {
  /** Called once there is no local save and the account has to answer. */
  readonly checking: () => void
  /** *Continue without an account*: leave the session unasked. */
  readonly localOnly: boolean
}

export interface SelectOptions extends Partial<SelectRequest> {
  readonly account: SaveStore
  readonly openLocal: () => Promise<LocalStore>
  readonly session?: Pick<Session, 'status' | 'unreachable' | 'start' | 'retry'>
}

/**
 * The save an account opens (ADR 0009 §8): the active one, or else the one
 * edited most recently.
 */
export function nextSave<T extends Pick<SaveSummary, 'is_active' | 'edited_at'>>(
  saves: readonly T[],
): T | undefined {
  const latest = (a: T, b: T) => (Date.parse(b.edited_at) > Date.parse(a.edited_at) ? b : a)
  return (
    saves.find((save) => save.is_active) ?? (saves.length > 0 ? saves.reduce(latest) : undefined)
  )
}

/**
 * Rejects with `unavailable` when IndexedDB cannot be opened, which boot shows
 * as the blocking screen (ADR 0003 §5). After `checking`, a rejection is the
 * account's instead: nobody could say whether there is a session, or the API
 * refused.
 */
export async function selectStore({
  account,
  openLocal,
  session = appSession,
  checking,
  localOnly = false,
}: SelectOptions): Promise<Selection> {
  const local = await openLocal()
  const [save] = await local.listSaves()
  if (save !== undefined) {
    return { mode: 'local', store: local, saveId: save.id }
  }
  const empty: Selection = { mode: 'local', store: local, saveId: null }
  if (localOnly || session.status.kind === 'signed-out' || session.status.kind === 'unavailable') {
    return empty
  }
  checking?.()
  await (session.unreachable ? session.retry() : session.start())
  if (session.unreachable) {
    throw new StorageError('unavailable', 'the sign-in host could not be reached')
  }
  if (session.status.kind !== 'signed-in') {
    return empty
  }
  const saves = await account.listSaves()
  const { userId } = session.status
  // Unreadable, they wait for another visit.
  const stashes = (await local.pendingWrites().catch(() => [])).filter((s) => s.user_id === userId)
  const inAccount = (stash: PendingWrites) => saves.some((save) => save.id === stash.save_id)
  const orphans = stashes.filter((stash) => !inAccount(stash))
  const newest = stashes.findLast(inAccount)
  if (newest !== undefined) {
    return { mode: 'account', store: account, saveId: newest.save_id, resumes: true, orphans }
  }
  const next = nextSave(saves)
  if (next !== undefined && !next.is_active) {
    // It decides only where the next visit starts (ADR 0031 §5).
    account.setActiveSave(next.id).catch(() => {})
  }
  return { mode: 'account', store: account, saveId: next?.id ?? null, orphans }
}
