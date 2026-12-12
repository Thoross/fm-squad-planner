import type { Snapshot } from '../../src/storage.js'
import { ids, newSeason } from './save.js'

export const snapshotFor = (aged: string[]): Snapshot => {
  return {
    kind: 'advance_season',
    club_id: ids.club,
    previous_season_id: ids.season,
    created_season_id: newSeason,
    aged_player_ids: aged,
    taken_at: '2027-06-30T18:00:00Z',
  }
}
