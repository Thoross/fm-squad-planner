// Test data for the storage specs: valid saves and rows, built through the
// shared package's own schemas so every default is the package's, not ours.
import {
  ENTITY_SCHEMAS,
  validateSave,
  type Batch,
  type BatchWrite,
  type Club,
  type SaveBundle,
  type SaveStore,
  type Season,
  type Snapshot,
} from '@thoross/fm-squad-planner-shared'
import schemaV3 from '../local/fixtures/schema-v3.json'
import { id } from '#specs/fixtures/utils.ts'

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
const SET_BY_THE_STORE = new Set(['version', 'created_at', 'updated_at'])

/**
 * A valid save with a row in every collection: 23 rows, from the save to a
 * transfer target, and five player positions. It is the frozen v3 fixture's
 * document with fresh ids and without the columns the store sets.
 */
export function fullSave(): SaveBundle {
  let text = JSON.stringify(schemaV3.document)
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

/** Store the next season together with its Advance Season undo record. */
export async function takeSeasonSnapshot(
  store: SaveStore,
  saveId: string,
  club: Club,
  year: number,
) {
  const next = season(club.id, year)
  const snapshot = snapshotFor(club, next)
  const taken = await store.applyBatch(
    saveId,
    batch([{ op: 'create', entity: 'season', row: next }], { snapshot }),
  )
  if (taken.outcome !== 'applied') {
    throw new Error(`snapshot setup: ${taken.outcome}`)
  }
  return { next, snapshot, revision: taken.revision }
}
