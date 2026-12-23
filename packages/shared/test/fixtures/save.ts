/**
 * A sound save, as the smallest thing every Group B rule can be tested
 * against: one club, one season, two players, one 4-2-3-1 formation with its
 * eleven positions (client ADR 0019 §5), one filled depth slot at the keeper's
 * position, a transfer plan with a sale and a signed target.
 */
import { saveBundleSchema, type SaveBundle } from '../../src/entities.js'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const newSeason = '00000000-0000-4000-8000-0000000000c1'
export const batchId = '00000000-0000-4000-8000-0000000000b1'

export const ids = {
  save: id(1),
  club: id(2),
  season: id(3),
  keeper: id(4),
  defender: id(5),
  formation: id(6),
  position: id(7),
  slot: id(8),
  plan: id(9),
  sale: id(10),
  target: id(11),
  otherClub: id(12),
} as const

/**
 * The ten outfield positions of the fixture's 4-2-3-1, each with the first
 * roles its group allows. The keeper's position is written out in full below,
 * because most tests reach for it as `formation_positions[0]`.
 */
const OUTFIELD: ReadonlyArray<readonly [string, string, string, string]> = [
  ['DR', 'Full-Back', 'Full-Back', 'Full-Back'],
  ['DCR', 'Centre-Back', 'Advanced Centre-Back', 'Centre-Back'],
  ['DCL', 'Centre-Back', 'Advanced Centre-Back', 'Centre-Back'],
  ['DL', 'Full-Back', 'Full-Back', 'Full-Back'],
  ['DMR', 'Defensive Midfield', 'Defensive Midfielder', 'Defensive Midfielder'],
  ['DML', 'Defensive Midfield', 'Defensive Midfielder', 'Defensive Midfielder'],
  ['AMR', 'Winger', 'Inside Forward', 'Inside Outlet Winger'],
  ['AMC', 'Attacking Midfield', 'Attacking Midfielder', 'Attacking Midfielder'],
  ['AML', 'Winger', 'Inside Forward', 'Inside Outlet Winger'],
  ['ST', 'Striker', 'Centre Forward', 'Centre Forward'],
]

/** The fixture's outfield position ids, in `OUTFIELD`'s order. */
export const outfieldPositionIds: readonly string[] = OUTFIELD.map((_, n) => id(20 + n))

export function soundSave(): SaveBundle {
  return saveBundleSchema.parse({
    save: {
      id: ids.save,
      name: 'Road to Europe',
      manager_name: 'A. Manager',
      save_type: 'journeyman',
      game_label: 'FM26',
      active_club_id: ids.club,
    },
    clubs: [
      {
        id: ids.club,
        save_id: ids.save,
        name: 'Hartlepool United',
        tenure_start: '2026-07-01',
        active_season_id: ids.season,
        active_formation_id: ids.formation,
      },
    ],
    seasons: [
      {
        id: ids.season,
        club_id: ids.club,
        label: '2026/27',
        start_date: '2026-07-01',
        end_date: '2027-06-30',
        wage_budget: 125000,
        wage_budget_period: 'per_week',
      },
    ],
    players: [
      {
        id: ids.keeper,
        club_id: ids.club,
        name: 'A. Keeper',
        best_position: 'GK',
        current_ability_stars: 3,
        current_ability_scale: 'first_team',
        potential_floor: 3,
        potential_ceiling: 4.5,
      },
      {
        id: ids.defender,
        club_id: ids.club,
        name: 'Y. Prospect',
        best_position: 'DC',
        current_ability_stars: 2.5,
        current_ability_scale: 'youth',
        potential_floor: 2.5,
        potential_ceiling: 4,
      },
    ],
    player_positions: [
      { player_id: ids.keeper, slot_code: 'GK' },
      { player_id: ids.defender, slot_code: 'DCR' },
    ],
    formations: [{ id: ids.formation, club_id: ids.club, name: '4-2-3-1' }],
    formation_positions: [
      {
        id: ids.position,
        formation_id: ids.formation,
        slot_code: 'GK',
        position_group: 'Goalkeeper',
        depth: 2,
        in_possession_role: 'Ball-Playing Goalkeeper',
        out_of_possession_role: 'Sweeper Keeper',
      },
      ...OUTFIELD.map(
        ([slot_code, position_group, in_possession_role, out_of_possession_role], n) => ({
          id: outfieldPositionIds[n],
          formation_id: ids.formation,
          slot_code,
          position_group,
          depth: 2,
          in_possession_role,
          out_of_possession_role,
        }),
      ),
    ],
    depth_slots: [
      {
        id: ids.slot,
        formation_position_id: ids.position,
        player_id: ids.keeper,
        rank: 1,
      },
    ],
    transfer_plans: [{ id: ids.plan, season_id: ids.season }],
    transfer_plan_sales: [{ id: ids.sale, plan_id: ids.plan, player_id: ids.defender }],
    transfer_plan_targets: [
      {
        id: ids.target,
        plan_id: ids.plan,
        name: 'A Striker',
        position_group: 'Striker',
        in_possession_role: 'Poacher',
        priority: 'high',
      },
    ],
  })
}
