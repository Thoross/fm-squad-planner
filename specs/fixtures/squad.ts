import { ENTITY_SCHEMAS, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { newSave } from './newSave'
import { id } from './utils'

/** The fixture club with Alan Able (24, 3★ DC), Solo Guy and two Twins. */
export const squad = (): SaveBundle => {
  const save = newSave()
  const clubId = save.clubs[0]!.id
  const player = (name: string, fields: object = {}) =>
    ENTITY_SCHEMAS.player.parse({
      id: id(),
      club_id: clubId,
      name,
      current_ability_stars: 3,
      current_ability_scale: 'first_team',
      potential_floor: 3,
      potential_ceiling: 4,
      version: 1,
      ...fields,
    })
  const players = [
    player('Alan Able', { age: 24 }),
    player('Solo Guy'),
    player('Twin'),
    player('Twin'),
  ]
  return {
    ...save,
    players,
    player_positions: players.map((p) => ({ player_id: p.id, slot_code: 'DC' })),
  }
}
