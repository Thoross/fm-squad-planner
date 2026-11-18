// A club's squad as the squad screen shows it: each player with their
// position set, which the save keeps in its own collection.
import type { Player, SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { NationCode, SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'

/** A player and their position set, which travel together into and out of a save. */
export interface PlayerWithPositions {
  readonly player: Player
  readonly positions: readonly SlotCode[]
}

export interface SquadMember extends PlayerWithPositions {
  /** The player's nation, or `null` when none is set. */
  readonly nation: NationCode | null
}

/**
 * The club's players in the save's order, each with their positions and
 * nation, typed here once: the package validated both on the way in.
 */
export function squadOf(save: SaveBundle, clubId: string): SquadMember[] {
  return save.players
    .filter((player) => player.club_id === clubId)
    .map((player) => ({
      player,
      positions: save.player_positions
        .filter((row) => row.player_id === player.id)
        .map((row) => row.slot_code as SlotCode),
      nation: player.nationality as NationCode | null,
    }))
}
