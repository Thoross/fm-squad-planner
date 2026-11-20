// What the depth chart grid draws (ADR 0007 §§1, 5): a row per formation
// position, a cell per configured rank, each named as a screen reader reads
// it, and where the cursor goes on an arrow key. Pure, so the component only
// renders and wires keys.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { positionsOf } from '#lib/formations/edits.ts'
import { currentAbilityText } from '@thoross/fm-squad-planner-design-system'
import { chartOf } from './operations.ts'
import { abilitySpoken, isNatural, seatsOf, squadRowName } from './pickers.ts'
import { inPosition } from './place.ts'

export interface GridCell {
  readonly rank: number
  /** `AMC #2, Kai Havertz, 4 first team`, or `AMC #2, empty`. */
  readonly name: string
  readonly player: {
    readonly id: string
    readonly name: string
    /** `4 FT`, as drawn. */
    readonly ability: string
    readonly outOfPosition: boolean
  } | null
}

export interface GridRow {
  readonly positionId: string
  readonly code: string
  readonly group: string
  readonly inPossessionRole: string | null
  readonly outOfPossessionRole: string | null
  readonly cells: readonly GridCell[]
}

/** The grid's rows, in the formation's order, each with a cell per configured rank. */
export function gridOf(save: SaveBundle, formationId: string): GridRow[] {
  const chart = chartOf(save, formationId)
  const players = new Map(save.players.map((p) => [p.id, p]))
  return positionsOf(save, formationId).map((position) => {
    const filled = inPosition(chart, position.id)
    const cells = Array.from({ length: position.depth }, (_, index): GridCell => {
      const rank = index + 1
      const slot = filled[index]
      const where = `${position.slot_code} #${rank}`
      if (slot === undefined) {
        return { rank, name: `${where}, empty`, player: null }
      }
      const player = players.get(slot.player_id)!
      const positions = save.player_positions
        .filter((row) => row.player_id === player.id)
        .map((row) => row.slot_code)
      const outOfPosition = !isNatural(positions, position.slot_code)
      const spoken = abilitySpoken(player.current_ability_stars, player.current_ability_scale)
      return {
        rank,
        name: `${where}, ${player.name}, ${spoken}${outOfPosition ? ', out of position' : ''}`,
        player: {
          id: player.id,
          name: player.name,
          ability: currentAbilityText(player.current_ability_stars, player.current_ability_scale),
          outOfPosition,
        },
      }
    })
    return {
      positionId: position.id,
      code: position.slot_code,
      group: position.position_group,
      inPossessionRole: position.in_possession_role,
      outOfPossessionRole: position.out_of_possession_role,
      cells,
    }
  })
}

/** A cell's element id, so focus can be given back to it. */
export const cellId = (positionId: string, rank: number): string =>
  `depth-cell-${positionId}-${rank}`

/** A squad row's element id, likewise. */
export const squadRowId = (playerId: string): string => `squad-row-${playerId}`

/** A cursor on the grid: a row and a rank, both from 0. */
export interface Cursor {
  readonly row: number
  readonly col: number
}

/**
 * Where an arrow, Home or End takes the cursor (ADR 0007 §1): ↑/↓ are
 * position, ←/→ rank, clamped at the edges. Rows differ in depth, so moving
 * between them keeps the rank where the new row has it. Other keys: `null`.
 */
export function moveCursor(rows: readonly GridRow[], at: Cursor, key: string): Cursor | null {
  const lastCol = (row: number) => rows[row].cells.length - 1
  const within = (row: number, col: number) => ({ row, col: Math.min(col, lastCol(row)) })
  switch (key) {
    case 'ArrowUp':
      return within(Math.max(0, at.row - 1), at.col)
    case 'ArrowDown':
      return within(Math.min(rows.length - 1, at.row + 1), at.col)
    case 'ArrowLeft':
      return { row: at.row, col: Math.max(0, at.col - 1) }
    case 'ArrowRight':
      return within(at.row, at.col + 1)
    case 'Home':
      return { row: at.row, col: 0 }
    case 'End':
      return within(at.row, Infinity)
    default:
      return null
  }
}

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
