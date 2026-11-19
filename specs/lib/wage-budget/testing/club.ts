// A stored save for the wage budget specs: a club in its second season, with a
// yearly budget of 260,000 p/a, and a past season budgeted weekly. The squad
// mixes periods, has an amateur on no wage and a player loaned out:
//   Alan Able    2,000 p/w  = 104,000 p/a
//   Bob Baker   52,000 p/a
//   Cara Amateur   no wage
//   Dan Out      1,500 p/w  =  78,000 p/a, loaned out
// So the bill is 234,000 p/a, or 156,000 p/a without Dan.
import { ENTITY_SCHEMAS, validateSave, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { newSave, player, season } from '../../storage/testing/fixtures'

export function wageSave(): SaveBundle {
  const base = newSave()
  const club = base.clubs[0]!
  const past = ENTITY_SCHEMAS.season.parse({
    ...season(club.id, 2026),
    wage_budget: 4000,
    wage_budget_period: 'per_week',
  })
  const current = ENTITY_SCHEMAS.season.parse({
    ...season(club.id, 2027),
    wage_budget: 260000,
    wage_budget_period: 'per_annum',
  })
  const named = (name: string, fields: object) => ({ ...player(club.id, name), ...fields })
  const result = validateSave({
    ...base,
    clubs: [{ ...club, active_season_id: current.id }],
    seasons: [past, current],
    players: [
      named('Alan Able', { wage_amount: 2000, wage_period: 'per_week' }),
      named('Bob Baker', { wage_amount: 52000, wage_period: 'per_annum' }),
      named('Cara Amateur', { contract_type: 'amateur' }),
      named('Dan Out', { ownership: 'loaned_out', wage_amount: 1500, wage_period: 'per_week' }),
    ],
  })
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  const doc = result.value
  return {
    ...doc,
    save: { ...doc.save, version: 1 },
    clubs: doc.clubs.map((row) => ({ ...row, version: 1 })),
    seasons: doc.seasons.map((row) => ({ ...row, version: 1 })),
    players: doc.players.map((row) => ({ ...row, version: 1 })),
  }
}
