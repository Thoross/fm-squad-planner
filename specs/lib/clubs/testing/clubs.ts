// Saves for the club specs: stored, as the active save holds them once its
// queue has settled, and with more clubs at the tenures given.
import { ENTITY_SCHEMAS, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { stored } from '../../season/testing/advanced'
import { id, newSave as unstored } from '../../storage/testing/fixtures'

/** A save as the active save holds it once stored: every row versioned. */
export const newSave = (): SaveBundle => stored(unstored())

/** `save` with a second club, its season and the tenure given, not active. */
export function withClub(
  save: SaveBundle,
  name: string,
  tenure: { start: string; end?: string | null },
): string {
  const clubId = id()
  const seasonId = id()
  save.clubs.push({
    ...ENTITY_SCHEMAS.club.parse({
      id: clubId,
      save_id: save.save.id,
      name,
      tenure_start: tenure.start,
      tenure_end: tenure.end ?? null,
      active_season_id: seasonId,
    }),
    version: 1,
  })
  save.seasons.push({
    ...ENTITY_SCHEMAS.season.parse({
      id: seasonId,
      club_id: clubId,
      label: '2020/21',
      start_date: '2020-07-01',
      end_date: '2021-06-30',
    }),
    version: 1,
  })
  return clubId
}
