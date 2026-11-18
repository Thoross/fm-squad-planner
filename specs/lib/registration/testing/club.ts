// A stored save for the registration specs: a club in its second season,
// whose foreign limit is a maybe, with two players exempt as under-21s and
// one counted because their age is unknown.
import { ENTITY_SCHEMAS, validateSave, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { newSave, player, season } from '../../storage/testing/fixtures'

export function registrationSave(): SaveBundle {
  const base = newSave()
  const club = base.clubs[0]!
  const past = { ...season(club.id, 2026), squad_max: 25 }
  const current = ENTITY_SCHEMAS.season.parse({
    ...season(club.id, 2027),
    league_name: 'Premier League',
    squad_max: 5,
    foreign_player_max: 1,
    homegrown_club_min: 2,
    loaned_out_max: 1,
    counts_u21: false,
  })
  const named = (name: string, fields: object) => ({ ...player(club.id, name), ...fields })
  const result = validateSave({
    ...base,
    clubs: [{ ...club, active_season_id: current.id }],
    // Oldest first, as a save gains them: the picker sorts them.
    seasons: [past, current],
    players: [
      named('Alan Able', { counts_as_foreign: true, homegrown_status: 'trained_at_club' }),
      named('Bob Baker', { counts_as_foreign: false }),
      named('Cara Unknown', { age: null, counts_as_foreign: null }),
      named('Dan Out', { ownership: 'loaned_out', counts_as_foreign: false }),
      named('Liam Croft', { age: 19, counts_as_foreign: null }),
      named('Theo Blake', { age: 17, contract_type: 'youth', counts_as_foreign: true }),
    ],
  })
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  // As the store returns it: every row has a version, so a change is an update.
  const doc = result.value
  return {
    ...doc,
    save: { ...doc.save, version: 1 },
    clubs: doc.clubs.map((row) => ({ ...row, version: 1 })),
    seasons: doc.seasons.map((row) => ({ ...row, version: 1 })),
    players: doc.players.map((row) => ({ ...row, version: 1 })),
  }
}
