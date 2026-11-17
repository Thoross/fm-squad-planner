// Test data for the storage specs: valid saves and rows, built through the
// shared package's own schemas so every default is the package's, not ours.
import {
  ENTITY_SCHEMAS,
  validateSave,
  type Batch,
  type BatchWrite,
  type Club,
  type Player,
  type SaveBundle,
  type Season,
  type Snapshot,
} from '@thoross/fm-squad-planner-shared'
import schemaV1 from '../local/fixtures/schema-v1.json'

export const id = (): string => crypto.randomUUID()

/** A valid save with one club, its season, and two players. No row carries a `version`. */
export function newSave(): SaveBundle {
  const saveId = id()
  const clubId = id()
  const seasonId = id()
  const result = validateSave({
    save: {
      id: saveId,
      manager_name: 'Test Manager',
      save_type: 'single_club',
      game_label: 'FM26',
      active_club_id: clubId,
    },
    clubs: [
      {
        id: clubId,
        save_id: saveId,
        name: 'Test United',
        tenure_start: '2026-07-01',
        active_season_id: seasonId,
      },
    ],
    seasons: [
      {
        id: seasonId,
        club_id: clubId,
        label: '2026/27',
        start_date: '2026-07-01',
        end_date: '2027-06-30',
      },
    ],
    players: [playerInput(clubId, 'Alan Able'), playerInput(clubId, 'Bob Baker')],
  })
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  return result.value
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
const SET_BY_THE_STORE = new Set(['version', 'created_at', 'updated_at'])

/**
 * A valid save with a row in every collection: 23 rows, from the save to a
 * transfer target, and five player positions. It is the frozen v1 fixture's
 * document with fresh ids and without the columns the store sets.
 */
export function fullSave(): SaveBundle {
  let text = JSON.stringify(schemaV1.document)
  for (const old of new Set(text.match(UUID))) {
    text = text.replaceAll(old, id())
  }
  const input: unknown = JSON.parse(text, (key, value: unknown) =>
    SET_BY_THE_STORE.has(key) ? undefined : value,
  )
  const result = validateSave(input)
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  return result.value
}

function playerInput(clubId: string, name: string) {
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

export function season(clubId: string, startYear: number): Season {
  return ENTITY_SCHEMAS.season.parse({
    id: id(),
    club_id: clubId,
    label: `${startYear}/${String(startYear + 1).slice(2)}`,
    start_date: `${startYear}-07-01`,
    end_date: `${startYear + 1}-06-30`,
  })
}

export function batch(writes: BatchWrite[], extra: Partial<Batch> = {}): Batch {
  return { batch_id: id(), writes, ...extra }
}

/** The Advance Season undo record for `club`, naming a season this batch creates. */
export function snapshotFor(
  club: Club,
  createdSeason: Season,
  agedPlayerIds: string[] = [],
): Snapshot {
  return {
    kind: 'advance_season',
    club_id: club.id,
    previous_season_id: club.active_season_id,
    created_season_id: createdSeason.id,
    aged_player_ids: agedPlayerIds,
    taken_at: '2027-07-01T00:00:00.000Z',
  }
}
