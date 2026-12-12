// A save with a 4-2-3-1 and a named squad, for the depth chart's specs.
import {
  ENTITY_SCHEMAS,
  type FormationPosition,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { addFormation, positionsOf } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { applyEdits } from '#lib/save/write-queue.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'

export interface ChartSave {
  save: SaveBundle
  formationId: string
  /** The formation's position with this slot code. */
  at: (code: string) => FormationPosition
  /** The player with this name's id. */
  idOf: (name: string) => string
}

/** One player: their name, natural positions and anything else to set. */
export type SquadEntry = readonly [name: string, positions: readonly string[], extra?: object]

/** A save whose active club has the 4-2-3-1 active and exactly `squad`, nobody slotted. */
export function chartSave(squad: readonly SquadEntry[]): ChartSave {
  let save = newSave()
  const club = save.clubs[0]
  save.players = []
  save.player_positions = []
  for (const [name, positions, extra] of squad) {
    const player = ENTITY_SCHEMAS.player.parse({
      id: id(),
      club_id: club.id,
      name,
      current_ability_stars: 3,
      current_ability_scale: 'first_team',
      potential_floor: 3,
      potential_ceiling: 4,
      ...extra,
    })
    save.players.push(player)
    save.player_positions.push(
      ...positions.map((slot_code) => ({ player_id: player.id, slot_code })),
    )
  }
  save = applyEdits(save, addFormation(save, club, '4-2-3-1', PRESETS[1].slots))
  const formationId = save.clubs[0].active_formation_id!
  return {
    save,
    formationId,
    at: (code) => positionsOf(save, formationId).find((p) => p.slot_code === code)!,
    idOf: (name) => save.players.find((p) => p.name === name)!.id,
  }
}

/** `save` with `players` in a position, rank 1 first. */
export function slotted(
  save: SaveBundle,
  positionId: string,
  players: readonly string[],
): SaveBundle {
  return {
    ...save,
    depth_slots: [
      ...save.depth_slots,
      ...players.map((player_id, index) =>
        ENTITY_SCHEMAS.depth_slot.parse({
          id: id(),
          formation_position_id: positionId,
          player_id,
          rank: index + 1,
        }),
      ),
    ],
  }
}
