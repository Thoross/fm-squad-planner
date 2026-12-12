// A club's squad as the squad screen shows it: each player with their
// position set, which the save keeps in its own collection.
import type { DepthSlot, Player, SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { NationCode, SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import type { Edit } from '#lib/save/write-queue.ts'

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

/** A depth slot a player fills, named as the delete confirm names it. */
export interface OccupiedSlot {
  readonly id: string
  /** `4-4-2 DCR #1`: the formation, the position and the rank. */
  readonly label: string
  readonly formationPositionId: string
  readonly formationId: string
  readonly formationName: string
  readonly slotCode: SlotCode
  readonly rank: number
}

/**
 * The depth slots a player fills, in the order the chart shows them: by
 * formation tab, then position row. A player holds a position once, so no two
 * of their slots share a row. Every slot's position and formation exist: the
 * package's Group B checks keep them.
 */
export function depthSlotsOf(save: SaveBundle, playerId: string): OccupiedSlot[] {
  const positions = new Map(save.formation_positions.map((fp) => [fp.id, fp]))
  const formations = new Map(save.formations.map((f) => [f.id, f]))
  return save.depth_slots
    .filter((slot) => slot.player_id === playerId)
    .map((slot) => {
      const position = positions.get(slot.formation_position_id)!
      return { slot, position, formation: formations.get(position.formation_id)! }
    })
    .sort(
      (a, b) =>
        a.formation.sort_order - b.formation.sort_order ||
        a.position.sort_order - b.position.sort_order,
    )
    .map(({ slot, position, formation }) => ({
      id: slot.id,
      label: `${formation.name} ${position.slot_code} #${slot.rank}`,
      formationPositionId: slot.formation_position_id,
      formationId: formation.id,
      formationName: formation.name,
      slotCode: position.slot_code as SlotCode,
      rank: slot.rank,
    }))
}

/**
 * Deleting a player, as one user action: their depth slots, the players ranked
 * below them pulled up a rank so no position is left with a gap (ADR 0007),
 * then the player. The slots go in the same batch, never by a cascade.
 */
export function deletePlayer(save: SaveBundle, playerId: string): Edit[] {
  const theirs = depthSlotsOf(save, playerId)
  const pulledUp = save.depth_slots.flatMap((slot): Edit[] => {
    const above = theirs.filter(
      (t) => t.formationPositionId === slot.formation_position_id && t.rank < slot.rank,
    ).length
    if (above === 0) {
      return []
    }
    // An update is written on the version the queue holds, not the row's own.
    const row: Partial<Pick<DepthSlot, 'version'>> & Omit<DepthSlot, 'version'> = {
      ...slot,
      rank: slot.rank - above,
    }
    delete row.version
    return [{ op: 'update', entity: 'depth_slot', row }]
  })
  return [
    ...theirs.map((slot): Edit => ({ op: 'delete', entity: 'depth_slot', id: slot.id })),
    ...pulledUp,
    { op: 'delete', entity: 'player', id: playerId },
  ]
}
