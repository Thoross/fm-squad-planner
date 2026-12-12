// A stored save for the registration specs: a club in its second season,
// whose foreign limit is a maybe, with two players exempt as under-21s and
// one counted because their age is unknown.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { twoSeasonClubSave } from '#specs/fixtures/twoSeasonClubSave.ts'

export function registrationSave(): SaveBundle {
  return twoSeasonClubSave({
    past: { squad_max: 25 },
    current: {
      league_name: 'Premier League',
      squad_max: 5,
      foreign_player_max: 1,
      homegrown_club_min: 2,
      loaned_out_max: 1,
      counts_u21: false,
    },
    squad: [
      { name: 'Alan Able', counts_as_foreign: true, homegrown_status: 'trained_at_club' },
      { name: 'Bob Baker', counts_as_foreign: false },
      { name: 'Cara Unknown', age: null, counts_as_foreign: null },
      { name: 'Dan Out', ownership: 'loaned_out', counts_as_foreign: false },
      { name: 'Liam Croft', age: 19, counts_as_foreign: null },
      { name: 'Theo Blake', age: 17, contract_type: 'youth', counts_as_foreign: true },
    ],
  })
}
