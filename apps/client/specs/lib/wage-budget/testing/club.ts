// A stored save for the wage budget specs: a club in its second season, with a
// yearly budget of 260,000 p/a, and a past season budgeted weekly. The squad
// mixes periods, has an amateur on no wage and a player loaned out:
//   Alan Able    2,000 p/w  = 104,000 p/a
//   Bob Baker   52,000 p/a
//   Cara Amateur   no wage
//   Dan Out      1,500 p/w  =  78,000 p/a, loaned out
// So the bill is 234,000 p/a, or 156,000 p/a without Dan.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { twoSeasonClubSave } from '#specs/fixtures/twoSeasonClubSave.ts'

export function wageSave(): SaveBundle {
  return twoSeasonClubSave({
    past: { wage_budget: 4000, wage_budget_period: 'per_week' },
    current: { wage_budget: 260000, wage_budget_period: 'per_annum' },
    squad: [
      { name: 'Alan Able', wage_amount: 2000, wage_period: 'per_week' },
      { name: 'Bob Baker', wage_amount: 52000, wage_period: 'per_annum' },
      { name: 'Cara Amateur', contract_type: 'amateur' },
      { name: 'Dan Out', ownership: 'loaned_out', wage_amount: 1500, wage_period: 'per_week' },
    ],
  })
}
