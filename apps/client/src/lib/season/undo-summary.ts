// The undo dialog reads its wording from the exact writes it will send.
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

/**
 * "2027/28", for *Undo Advance Season: …*, or `null` once moot. The header's
 * context line names the club, and the undo shows only on that club's screens
 * (ADR 0004 §6, amended 2026-12-14).
 */
export function undoLabel(save: SaveBundle, snapshot: Snapshot | null): string | null {
  return subject(save, snapshot)?.season ?? null
}

/** Advance Season's warning that it replaces the one undo (ADR 0004 §6). */
export function replaceText(save: SaveBundle, snapshot: Snapshot | null): string | null {
  const s = subject(save, snapshot)
  return s && `This replaces the undo for ${s.club} → ${s.season}`
}

/** The upload's warning that the undo stays behind (ADR 0004 §7), or `null` with none to lose. */
export const uploadText = (save: SaveBundle, snapshot: Snapshot | null): string | null => {
  const s = subject(save, snapshot)
  return s && `Your undo for ${s.club} → ${s.season} won’t carry over to your account`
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
