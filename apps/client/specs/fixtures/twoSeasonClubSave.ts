import {
  validateSave,
  type Player,
  type SaveBundle,
  type Season,
} from '@thoross/fm-squad-planner-shared'
import { season } from '#specs/lib/storage/testing/fixtures.ts'
import { newSave } from './newSave.ts'
import { storedSave } from './storedSave.ts'
import { player } from './utils.ts'

/** A stored save in its second season, with both seasons in chronological order. */
export const twoSeasonClubSave = ({
  past,
  current,
  squad,
}: {
  past: Partial<Season>
  current: Partial<Season>
  squad: readonly (Partial<Player> & Pick<Player, 'name'>)[]
}): SaveBundle => {
  const base = newSave()
  const club = base.clubs[0]!
  const active = { ...season(club.id, 2027), ...current }
  const result = validateSave({
    ...base,
    clubs: [{ ...club, active_season_id: active.id }],
    seasons: [{ ...season(club.id, 2026), ...past }, active],
    players: squad.map((fields) => ({ ...player(club.id, fields.name), ...fields })),
  })
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  return storedSave(result.value)
}
