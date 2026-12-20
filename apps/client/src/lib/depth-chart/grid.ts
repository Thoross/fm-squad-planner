// The squad list on the pitch toolbar's own tab (ADR 0007 §4, FA 17): its
// rows, each named as a screen reader reads it, in their two groups; and how
// much of the formation is covered. Pure, so the component only renders and
// wires keys.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { seatsOf, squadRowName } from './pickers.ts'

/** A position card's element id, so focus can be given to it. */
export const cardId = (positionId: string): string => `position-card-${positionId}`

/** A squad row's element id, so focus can be given back to it. */
export const squadRowId = (playerId: string): string => `squad-row-${playerId}`

/** A squad-list row: the player, and their name as the listbox reads it. */
export interface SquadRow {
  readonly id: string
  readonly name: string
  /** `Jakub Kiwior, DCL #2`, or `…, unassigned`. */
  readonly label: string
  readonly seats: readonly string[]
}

/**
 * The squad beside the chart (ADR 0007 §4), in two groups: *Not in this
 * formation*, then *In the chart*. Each keeps the squad's order.
 */
export function squadGroupsOf(
  save: SaveBundle,
  formationId: string,
): { unassigned: SquadRow[]; inChart: SquadRow[] } {
  const clubId = save.formations.find((f) => f.id === formationId)!.club_id
  const rows = save.players
    .filter((p) => p.club_id === clubId)
    .map((player): SquadRow => {
      const seats = seatsOf(save, formationId, player.id)
      return { id: player.id, name: player.name, label: squadRowName(player.name, seats), seats }
    })
  return {
    unassigned: rows.filter((r) => r.seats.length === 0),
    inChart: rows.filter((r) => r.seats.length > 0),
  }
}

/**
 * How many of the formation's positions have someone available: a player in
 * the chart there who isn't loaned out, as the pitch's cover counts them.
 */
export function coveredCount(save: SaveBundle, formationId: string): number {
  const away = new Set(save.players.filter((p) => p.ownership === 'loaned_out').map((p) => p.id))
  const positions = new Set(
    save.formation_positions.filter((fp) => fp.formation_id === formationId).map((fp) => fp.id),
  )
  return new Set(
    save.depth_slots
      .filter((s) => positions.has(s.formation_position_id) && !away.has(s.player_id))
      .map((s) => s.formation_position_id),
  ).size
}
