import { ENTITY_SCHEMAS, type Player, type Season } from '@thoross/fm-squad-planner-shared'
import { season } from '#specs/lib/storage/testing/fixtures.ts'
import { id, playerInput } from './utils.ts'

/** Players and seasons belonging to the same club, with fields set by each test. */
export const clubRows = (playerDefaults: Partial<Player>) => {
  const clubId = id()
  return {
    player(name: string, fields: Partial<Player> = {}): Player {
      return ENTITY_SCHEMAS.player.parse({
        ...playerInput(clubId, name),
        ...playerDefaults,
        ...fields,
      })
    },
    season(fields: Partial<Season> = {}): Season {
      return ENTITY_SCHEMAS.season.parse({ ...season(clubId, 2026), ...fields })
    },
  }
}
