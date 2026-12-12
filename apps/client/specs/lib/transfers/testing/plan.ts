// A stored save for the transfer planner specs: a club in its second season,
// 2027/28, after 2026/27, with three players and no transfer plan yet.
// `withPlan` gives a season a stored plan, with sales and targets.
import {
  ENTITY_SCHEMAS,
  validateSave,
  type SaveBundle,
  type TransferPlanSale,
  type TransferPlanTarget,
} from '@thoross/fm-squad-planner-shared'
import { season } from '../../storage/testing/fixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { player } from '#specs/fixtures/utils.ts'

export function plannerSave(): SaveBundle {
  const base = newSave()
  const club = base.clubs[0]!
  const past = season(club.id, 2026)
  const current = season(club.id, 2027)
  const result = validateSave({
    ...base,
    clubs: [{ ...club, active_season_id: current.id }],
    seasons: [past, current],
    players: [
      { ...player(club.id, 'Alan Able'), wage_amount: 2000, wage_period: 'per_week' },
      player(club.id, 'Bob Baker'),
      player(club.id, 'Cara Clay'),
    ],
  })
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  return stored(result.value)
}

type SaleInput = { player: string } & Partial<TransferPlanSale>
type TargetInput = Partial<TransferPlanTarget>

/**
 * `save` with a stored plan for the season labelled `label`: a sale for each
 * named player and the targets given, added a minute apart in that order.
 */
export function withPlan(
  save: SaveBundle,
  label: string,
  { sales = [], targets = [] }: { sales?: SaleInput[]; targets?: TargetInput[] } = {},
): SaveBundle {
  const seasonId = save.seasons.find((s) => s.label === label)!.id
  const plan = ENTITY_SCHEMAS.transfer_plan.parse({ id: crypto.randomUUID(), season_id: seasonId })
  let minute = 0
  const at = () => `2027-07-01T00:${String(minute++).padStart(2, '0')}:00.000Z`
  const result = validateSave({
    ...save,
    transfer_plans: [...save.transfer_plans, plan],
    transfer_plan_sales: [
      ...save.transfer_plan_sales,
      ...sales.map(({ player, ...fields }) => ({
        id: crypto.randomUUID(),
        plan_id: plan.id,
        player_id: save.players.find((p) => p.name === player)!.id,
        created_at: at(),
        ...fields,
      })),
    ],
    transfer_plan_targets: [
      ...save.transfer_plan_targets,
      ...targets.map((fields) => ({
        id: crypto.randomUUID(),
        plan_id: plan.id,
        created_at: at(),
        ...fields,
      })),
    ],
  })
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  return stored(result.value)
}

/** Every row as the store hands it back: at version 1. */
function stored(doc: SaveBundle): SaveBundle {
  const v1 = <T extends object>(rows: T[]) => rows.map((row) => ({ ...row, version: 1 }))
  return {
    ...doc,
    save: { ...doc.save, version: 1 },
    clubs: v1(doc.clubs),
    seasons: v1(doc.seasons),
    players: v1(doc.players),
    transfer_plans: v1(doc.transfer_plans),
    transfer_plan_sales: v1(doc.transfer_plan_sales),
    transfer_plan_targets: v1(doc.transfer_plan_targets),
  }
}
