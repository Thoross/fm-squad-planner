/**
 * A sound save, as the smallest thing every Group B rule can be tested
 * against: one club, one season, two players, one formation with one position,
 * one filled depth slot, a transfer plan with a sale and a signed target.
 */
import { saveBundleSchema, type SaveBundle } from '../../src/entities.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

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
	otherClub: id(12)
} as const;

export function soundSave(): SaveBundle {
	return saveBundleSchema.parse({
		save: {
			id: ids.save,
			manager_name: 'A. Manager',
			save_type: 'journeyman',
			game_label: 'FM26',
			active_club_id: ids.club,
			is_active: true
		},
		clubs: [
			{
				id: ids.club,
				save_id: ids.save,
				name: 'Hartlepool United',
				tenure_start: '2026-07-01',
				active_season_id: ids.season,
				active_formation_id: ids.formation
			}
		],
		seasons: [
			{
				id: ids.season,
				club_id: ids.club,
				label: '2026/27',
				start_date: '2026-07-01',
				end_date: '2027-06-30',
				wage_budget: 125000,
				wage_budget_period: 'per_week'
			}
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
				potential_ceiling: 4.5
			},
			{
				id: ids.defender,
				club_id: ids.club,
				name: 'Y. Prospect',
				best_position: 'DC',
				current_ability_stars: 2.5,
				current_ability_scale: 'youth',
				potential_floor: 2.5,
				potential_ceiling: 4
			}
		],
		player_positions: [
			{ player_id: ids.keeper, slot_code: 'GK' },
			{ player_id: ids.defender, slot_code: 'DCR' }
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
				out_of_possession_role: 'Sweeper Keeper'
			}
		],
		depth_slots: [
			{
				id: ids.slot,
				formation_position_id: ids.position,
				player_id: ids.keeper,
				rank: 1
			}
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
				priority: 'high'
			}
		]
	});
}
