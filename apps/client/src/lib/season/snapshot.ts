import type { BatchWrite, Snapshot } from '@thoross/fm-squad-planner-shared'

/**
 * Whether `writes` delete the snapshot's club or its created season, which
 * leaves nothing to undo: their batch must consume the snapshot (ADR 0004 §6).
 */
export function makesMoot(writes: readonly BatchWrite[], snapshot: Snapshot | null): boolean {
  return (
    snapshot !== null &&
    writes.some(
      (w) =>
        w.op === 'delete' &&
        ((w.entity === 'club' && w.id === snapshot.club_id) ||
          (w.entity === 'season' && w.id === snapshot.created_season_id)),
    )
  )
}
