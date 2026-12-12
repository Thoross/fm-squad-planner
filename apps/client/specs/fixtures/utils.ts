import { type Player, ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'

export const id = (): string => crypto.randomUUID()

export const playerInput = (clubId: string, name: string) => {
  return {
    id: id(),
    club_id: clubId,
    name,
    age: 24,
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
  }
}

export function player(clubId: string, name = 'New Player'): Player {
  return ENTITY_SCHEMAS.player.parse(playerInput(clubId, name))
}
