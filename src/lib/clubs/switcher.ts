// The journeyman club switcher (ADR 0009 §§3, 12): the clubs in its order,
// and a switch as the one edit it makes. Plain `.ts`, so the header only
// renders these.
import type { Club, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { bare } from '#lib/formations/edits.ts'
import type { Edit } from '#lib/save/write-queue.ts'

/**
 * The club switcher's order (ADR 0009 §12): clubs still in post first, then
 * by tenure start, newest first.
 */
export function clubsInOrder(save: SaveBundle): Club[] {
  return [...save.clubs].sort(
    (a, b) =>
      Number(a.tenure_end !== null) - Number(b.tenure_end !== null) ||
      b.tenure_start.localeCompare(a.tenure_start),
  )
}

/** Switching club: one write of the save's pointer (ADR 0009 §3). */
export const switchClub = (save: SaveBundle, clubId: string): Edit[] => [
  { op: 'update', entity: 'save', row: { ...bare(save.save), active_club_id: clubId } },
]
