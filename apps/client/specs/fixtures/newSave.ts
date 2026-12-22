import { validateSave, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { id, playerInput } from './utils'

/** A valid save with one club, its season, and two players. No row carries a `version`. */
export const newSave = (): SaveBundle => {
  const saveId = id()
  const clubId = id()
  const seasonId = id()
  const result = validateSave({
    save: {
      id: saveId,
      name: 'Test Manager',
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
