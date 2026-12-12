// The squad list beside the depth chart's pitch (ADR 0007 §4): its rows, each
// named as a screen reader reads it, in their two groups. Pure, so the
// component only renders and wires keys.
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
