// Undo Advance Season (ADR 0004 §§1–5): an ordinary batch, built over the save
// as it is now, that reverses only what the advance did. Edits made since
// survive. The confirm is built from this batch, so it names exactly what the
// batch deletes. Pure and client-only, like `advanceSeason`.
import {
  targetDisplay,
  type Batch,
  type BatchWrite,
  type SaveBundle,
  type Season,
  type Snapshot,
  type TransferPlanSale,
  type TransferPlanTarget,
  type UpdateWrite,
} from '@thoross/fm-squad-planner-shared'
import { deleteOf, updateOf } from './writes.ts'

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

/**
 * Whether `writes` delete the snapshot's club or its created season, which
 * leaves nothing to undo: their batch must consume the snapshot (ADR 0004 §6).
 */
export function makesMoot(writes: readonly BatchWrite[], snapshot: Snapshot | null): boolean {
  return writes.some(
    (w) =>
      w.op === 'delete' &&
      ((w.entity === 'club' && w.id === snapshot?.club_id) ||
        (w.entity === 'season' && w.id === snapshot?.created_season_id)),
  )
}

/** What an undo batch deletes, as rows of the save it was built over. */
export interface UndoRemovals {
  readonly season: Season | null
  readonly plan: boolean
  readonly sales: readonly TransferPlanSale[]
  readonly targets: readonly TransferPlanTarget[]
}

/** The rows `batch` deletes, read from the batch itself. */
export function undoRemovals(save: SaveBundle, batch: Batch): UndoRemovals {
  const deleted = (entity: BatchWrite['entity']) =>
    new Set(batch.writes.flatMap((w) => (w.op === 'delete' && w.entity === entity ? [w.id] : [])))
  const seasons = deleted('season')
  const sales = deleted('transfer_plan_sale')
  const targets = deleted('transfer_plan_target')
  return {
    season: save.seasons.find((s) => seasons.has(s.id)) ?? null,
    plan: deleted('transfer_plan').size > 0,
    sales: save.transfer_plan_sales.filter((s) => sales.has(s.id)),
    targets: save.transfer_plan_targets.filter((t) => targets.has(t.id)),
  }
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The undo confirm's sentence, naming every row the batch removes. */
export function undoText(save: SaveBundle, removals: UndoRemovals): string {
  if (removals.season === null) {
    return 'This removes nothing.'
  }
  const label = removals.season.label
  if (!removals.plan) {
    return `This removes ${label}.`
  }
  const nameOf = new Map(save.players.map((p) => [p.id, p.name]))
  const lists = [
    removals.sales.length > 0 &&
      `${count(removals.sales.length, 'player', 'players')} to sell (${removals.sales
        .map((s) => nameOf.get(s.player_id))
        .join(', ')})`,
    removals.targets.length > 0 &&
      `${count(removals.targets.length, 'target', 'targets')} (${removals.targets
        .map(targetDisplay)
        .join(', ')})`,
  ].filter((list) => list !== false)
  if (lists.length === 0) {
    return `This removes ${label} and its empty transfer plan.`
  }
  return `This removes ${label} and its transfer plan: ${lists.join(' and ')}.`
}

/** The snapshot's club and created season, read live so a rename shows. */
function subject(save: SaveBundle, snapshot: Snapshot | null) {
  const club = save.clubs.find((c) => c.id === snapshot?.club_id)
  const season = save.seasons.find((s) => s.id === snapshot?.created_season_id)
  return club && season ? { club: club.name, season: season.label } : null
}

/** "Club A, 2027/28", for *Undo Advance Season: …*, or `null` once moot. */
export function undoLabel(save: SaveBundle, snapshot: Snapshot | null): string | null {
  const s = subject(save, snapshot)
  return s && `${s.club}, ${s.season}`
}

/** Advance Season's warning that it replaces the one undo (ADR 0004 §6). */
export function replaceText(save: SaveBundle, snapshot: Snapshot | null): string | null {
  const s = subject(save, snapshot)
  return s && `This replaces the undo for ${s.club} → ${s.season}`
}

/** The confirm's second sentence: where the undo batch points the club back. */
export function returnText(save: SaveBundle, batch: Batch): string {
  const write = batch.writes.find(
    (w): w is Extract<UpdateWrite, { entity: 'club' }> => w.op === 'update' && w.entity === 'club',
  )
  if (write === undefined) {
    return 'Nothing else changes.'
  }
  const club = write.row
  const season = save.seasons.find((s) => s.id === club.active_season_id)
  const back = season ? `goes back to ${season.label}` : 'is left with no season'
  return `${club.name} ${back} and ages count back by one. Changes made since are kept.`
}
