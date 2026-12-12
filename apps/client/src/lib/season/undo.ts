// Undo Advance Season (ADR 0004 §§1–5): an ordinary batch, built over the save
// as it is now, that reverses only what the advance did. Edits made since
// survive. The confirm is built from this batch, so it names exactly what the
// batch deletes. Pure and client-only, like `advanceSeason`.
import {
  type Batch,
  type BatchWrite,
  type SaveBundle,
  type Snapshot,
} from '@thoross/fm-squad-planner-shared'
import { deleteOf, updateOf } from './writes.ts'

export { makesMoot } from './snapshot.ts'
export {
  replaceText,
  returnText,
  undoLabel,
  undoRemovals,
  undoText,
  type UndoRemovals,
} from './undo-summary.ts'

/** The package's youngest age: counting back never goes below it. */
export const YOUNGEST_AGE = 14

/**
 * The undo batch. It points the club back at the season it was on (or, if that
 * was deleted, its latest remaining season by start date, or none), counts back
 * the age of each aged player who still has one, and deletes the created
 * season with its transfer plan. It always consumes the snapshot; once the
 * club or the created season is gone there is nothing else to undo.
 */
export function undoAdvance(
  save: SaveBundle,
  snapshot: Snapshot,
  mint: { readonly batchId?: string } = {},
): Batch {
  const batch_id = mint.batchId ?? crypto.randomUUID()
  const club = save.clubs.find((c) => c.id === snapshot.club_id)
  const created = save.seasons.find((s) => s.id === snapshot.created_season_id)
  if (club === undefined || created === undefined) {
    return { batch_id, writes: [], consume_snapshot: true }
  }

  const remaining = save.seasons.filter((s) => s.club_id === club.id && s.id !== created.id)
  // A club that had no season goes back to none. Only a previous season
  // deleted since falls back to the latest remaining one (ADR 0004 §4).
  const previous =
    snapshot.previous_season_id === null
      ? null
      : (remaining.find((s) => s.id === snapshot.previous_season_id) ??
        remaining.toSorted((a, b) => b.start_date.localeCompare(a.start_date))[0] ??
        null)

  const aged = new Set(snapshot.aged_player_ids)
  const ageBack = save.players
    .filter((p) => aged.has(p.id) && p.age !== null)
    .map((p) => updateOf('player', p, { age: Math.max(YOUNGEST_AGE, p.age! - 1) }))

  const plans = save.transfer_plans.filter((p) => p.season_id === created.id)
  const planIds = new Set(plans.map((p) => p.id))
  const writes: BatchWrite[] = [
    // The pointer moves first, so the season's delete has no pointer to null.
    updateOf('club', club, { active_season_id: previous?.id ?? null }),
    ...ageBack,
    ...save.transfer_plan_sales
      .filter((s) => planIds.has(s.plan_id))
      .map((s) => deleteOf('transfer_plan_sale', s)),
    ...save.transfer_plan_targets
      .filter((t) => planIds.has(t.plan_id))
      .map((t) => deleteOf('transfer_plan_target', t)),
    ...plans.map((p) => deleteOf('transfer_plan', p)),
    deleteOf('season', created),
  ]
  return { batch_id, writes, consume_snapshot: true }
}
