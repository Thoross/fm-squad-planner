// The selector (ADR 0002 §9): the one place that picks a SaveStore, run at boot
// and after each transition. A local save wins; only without one does it ask
// whether there is a session, and it asks second.
import type { SaveStore } from '@thoross/fm-squad-planner-shared'
import { openLocalStore } from './local'

export interface Selection {
  readonly mode: 'local'
  readonly store: SaveStore
  /** The save to open, or null when there is none and setup comes next. */
  readonly saveId: string | null
}

/**
 * Rejects with `unavailable` when IndexedDB cannot be opened, which boot shows
 * as the blocking screen (ADR 0003 §5).
 */
export async function selectStore(
  openLocal: () => Promise<SaveStore> = () => openLocalStore(),
): Promise<Selection> {
  const local = await openLocal()
  const [save] = await local.listSaves()
  if (save !== undefined) {
    return { mode: 'local', store: local, saveId: save.id }
  }
  // A session would pick the remote store here. Account mode is ticket 32.
  return { mode: 'local', store: local, saveId: null }
}
