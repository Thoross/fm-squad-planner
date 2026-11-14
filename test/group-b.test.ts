/**
 * Group B — one save is enough.
 *
 * The point of these tests is the claim client ADR 0001 rests on: every one of
 * these rules is applied here, with no session and no server, because a local
 * user holds a complete save in the browser. If any of them needed the API,
 * local mode would be a degraded validator and the shared seam would not hold.
 */
import { describe, expect, it } from 'vitest';
import { validateSave, validateSaveBundle } from '../src/validation/index.js';
import { ids, outfieldPositionIds, soundSave } from './fixtures/save.js';

describe('a sound save has nothing to report', () => {
	it('passes Group A and Group B together', () => {
		const result = validateSave(soundSave());
		expect(result.ok).toBe(true);
		expect(result.rejections).toEqual([]);
	});
});

describe('a depth slot points at a player who is in the club', () => {
	it('rejects a slot naming a player who is not in the save', () => {
		const save = soundSave();
		save.depth_slots[0]!.player_id = ids.otherClub;
		const found = validateSaveBundle(save);
		expect(found.map((r) => r.rule)).toContain('missing_parent');
	});

	it('rejects a slot holding another club’s player', () => {
		const save = soundSave();
		save.clubs.push({ ...save.clubs[0]!, id: ids.otherClub, name: 'Elsewhere FC' });
		save.players[0]!.club_id = ids.otherClub;
		const found = validateSaveBundle(save);
		expect(found.map((r) => r.rule)).toContain('wrong_club');
	});

	it('rejects a slot naming a formation position that is not there', () => {
		const save = soundSave();
		save.depth_slots[0]!.formation_position_id = ids.otherClub;
		expect(validateSaveBundle(save).length).toBeGreaterThan(0);
	});
});

describe('a formation position uses roles valid for its position group', () => {
	it('rejects an in-possession role from another group', () => {
		const save = soundSave();
		save.formation_positions[0]!.in_possession_role = 'Poacher';
		const found = validateSaveBundle(save);
		expect(found[0]?.rule).toBe('role_not_valid_for_position');
		expect(found[0]?.path).toEqual(['in_possession_role']);
	});

	it('rejects an out-of-possession role used in possession', () => {
		const save = soundSave();
		save.formation_positions[0]!.in_possession_role = 'Sweeper Keeper';
		expect(validateSaveBundle(save).length).toBe(1);
	});

	it('accepts a role name that is valid under this group but not every group', () => {
		const save = soundSave();
		const right = save.formation_positions.find((p) => p.slot_code === 'DR')!;
		right.slot_code = 'MR';
		right.position_group = 'Wide Midfield';
		right.in_possession_role = 'Winger';
		right.out_of_possession_role = 'Wide Midfielder';
		expect(validateSaveBundle(save)).toEqual([]);
	});

	it('rejects a target whose role does not match its group', () => {
		const save = soundSave();
		save.transfer_plan_targets[0]!.in_possession_role = 'Sweeper Keeper';
		expect(validateSaveBundle(save)[0]?.rule).toBe('role_not_valid_for_position');
	});
});

describe('a player never holds two ranks within one formation position', () => {
	it('rejects the same player twice at one position', () => {
		const save = soundSave();
		save.depth_slots.push({ ...save.depth_slots[0]!, id: ids.target, rank: 2 });
		const found = validateSaveBundle(save);
		expect(found.map((r) => r.rule)).toContain('duplicate');
		expect(found[0]?.label).toBe('A. Keeper');
	});

	it('rejects two players claiming one rank', () => {
		const save = soundSave();
		save.depth_slots.push({
			...save.depth_slots[0]!,
			id: ids.target,
			player_id: ids.defender,
			rank: 1
		});
		expect(validateSaveBundle(save).some((r) => r.path.includes('rank'))).toBe(true);
	});

	it('allows one player at several positions within one formation', () => {
		const save = soundSave();
		const centreBack = save.formation_positions.find((p) => p.slot_code === 'DCR')!;
		save.depth_slots.push({
			...save.depth_slots[0]!,
			id: ids.target,
			formation_position_id: centreBack.id
		});
		// Counting once toward squad size is a query, not a constraint: the same
		// player at two positions is legal.
		expect(validateSaveBundle(save)).toEqual([]);
	});

	it('rejects a rank beyond the configured depth', () => {
		const save = soundSave();
		save.depth_slots[0]!.rank = 3; // depth is 2
		expect(validateSaveBundle(save).some((r) => r.path.includes('rank'))).toBe(true);
	});
});

describe('a signed target points at a real player record', () => {
	it('rejects a target signed to a player who is not in the save', () => {
		const save = soundSave();
		save.transfer_plan_targets[0]!.signed_at = '2027-01-15';
		save.transfer_plan_targets[0]!.signed_player_id = ids.otherClub;
		expect(validateSaveBundle(save)[0]?.rule).toBe('missing_parent');
	});

	it('rejects two targets signed to one player', () => {
		const save = soundSave();
		save.transfer_plan_targets[0]!.signed_at = '2027-01-15';
		save.transfer_plan_targets[0]!.signed_player_id = ids.defender;
		save.transfer_plan_targets.push({
			...save.transfer_plan_targets[0]!,
			id: ids.sale,
			name: 'Another Striker'
		});
		expect(validateSaveBundle(save).some((r) => r.rule === 'duplicate')).toBe(true);
	});

	it('accepts a signed target that points at a real player', () => {
		const save = soundSave();
		save.transfer_plan_targets[0]!.signed_at = '2027-01-15';
		save.transfer_plan_targets[0]!.signed_player_id = ids.defender;
		expect(validateSaveBundle(save)).toEqual([]);
	});
});

describe('seasons within one club may not overlap', () => {
	it('rejects an overlap at the same club', () => {
		const save = soundSave();
		save.seasons.push({
			...save.seasons[0]!,
			id: ids.sale,
			label: '2027/28',
			start_date: '2027-06-01',
			end_date: '2028-05-31'
		});
		expect(validateSaveBundle(save).some((r) => r.rule === 'duplicate')).toBe(true);
	});

	it('allows the same label at two clubs, and overlapping seasons across them', () => {
		const save = soundSave();
		save.clubs.push({
			...save.clubs[0]!,
			id: ids.otherClub,
			name: 'Elsewhere FC',
			active_season_id: null,
			active_formation_id: null
		});
		save.seasons.push({ ...save.seasons[0]!, id: ids.sale, club_id: ids.otherClub });
		// A season is not a club boundary: nothing compares seasons across clubs.
		expect(validateSaveBundle(save)).toEqual([]);
	});
});

describe('the three active pointers stay inside their parent', () => {
	it('rejects an active club that is not in the save', () => {
		const save = soundSave();
		save.save.active_club_id = ids.otherClub;
		expect(validateSaveBundle(save)[0]?.rule).toBe('dangling_pointer');
	});

	it('rejects an active season belonging to another club', () => {
		const save = soundSave();
		save.clubs.push({
			...save.clubs[0]!,
			id: ids.otherClub,
			name: 'Elsewhere FC',
			active_season_id: ids.season,
			active_formation_id: null
		});
		expect(validateSaveBundle(save).some((r) => r.path.includes('active_season_id'))).toBe(true);
	});

	it('rejects an active formation belonging to another club', () => {
		const save = soundSave();
		save.clubs.push({
			...save.clubs[0]!,
			id: ids.otherClub,
			name: 'Elsewhere FC',
			active_season_id: null,
			active_formation_id: ids.formation
		});
		expect(validateSaveBundle(save).some((r) => r.path.includes('active_formation_id'))).toBe(true);
	});
});

describe('one transfer plan per season', () => {
	it('rejects a second plan for one season', () => {
		const save = soundSave();
		save.transfer_plans.push({ ...save.transfer_plans[0]!, id: ids.sale });
		expect(validateSaveBundle(save).some((r) => r.rule === 'duplicate')).toBe(true);
	});

	it('rejects a sell-list entry naming a player who is not in the save', () => {
		const save = soundSave();
		save.transfer_plan_sales[0]!.player_id = ids.otherClub;
		expect(validateSaveBundle(save)[0]?.rule).toBe('missing_parent');
	});
});

describe('Group C is absent on purpose', () => {
	it('says nothing about ownership, because no record carries a user', () => {
		const save = soundSave();
		// There is no user_id anywhere in the shape to be wrong about.
		expect(Object.keys(save.save)).not.toContain('user_id');
		expect(validateSaveBundle(save)).toEqual([]);
	});
});

describe('ranks within a formation position have no gaps (client ADR 0007)', () => {
	it('accepts ranks 1..n', () => {
		const save = soundSave();
		save.depth_slots.push({
			...save.depth_slots[0]!,
			id: ids.target,
			player_id: ids.defender,
			rank: 2
		});
		expect(validateSaveBundle(save).filter((r) => r.rule === 'rank_gap')).toEqual([]);
	});

	it('refuses a chart with rank 1 empty', () => {
		const save = soundSave();
		save.depth_slots[0]!.rank = 2;
		const found = validateSaveBundle(save);
		expect(found).toEqual([
			expect.objectContaining({
				entity: 'depth_slot',
				id: ids.slot,
				rule: 'rank_gap',
				path: ['rank']
			})
		]);
	});

	it('reports the gap once per position, on the first slot past it', () => {
		const save = soundSave();
		save.formation_positions[0]!.depth = 5;
		save.depth_slots[0]!.rank = 1;
		save.depth_slots.push(
			{ ...save.depth_slots[0]!, id: ids.target, player_id: ids.defender, rank: 3 },
			{ ...save.depth_slots[0]!, id: ids.sale, player_id: ids.otherClub, rank: 5 }
		);
		const gaps = validateSaveBundle(save).filter((r) => r.rule === 'rank_gap');
		expect(gaps).toHaveLength(1);
		expect(gaps[0]).toMatchObject({ id: ids.target });
		expect(gaps[0]!.message).toContain('Rank 2');
	});
});

describe('a formation is exactly eleven positions, one of them GK (client ADR 0019 §5)', () => {
	const sizeRejections = (save: ReturnType<typeof soundSave>) =>
		validateSaveBundle(save).filter((r) => r.rule === 'formation_size');

	it('accepts the sound 4-2-3-1', () => {
		expect(sizeRejections(soundSave())).toEqual([]);
	});

	it('refuses ten, naming the formation and the count it found', () => {
		const save = soundSave();
		save.formation_positions = save.formation_positions.filter(
			(p) => p.id !== outfieldPositionIds[9]
		);
		expect(sizeRejections(save)).toEqual([
			{
				entity: 'formation',
				id: ids.formation,
				label: '4-2-3-1',
				index: 0,
				rule: 'formation_size',
				path: [],
				message:
					'This formation has 10 positions. A formation needs exactly eleven positions, one of them the goalkeeper.'
			}
		]);
	});

	it('refuses twelve', () => {
		const save = soundSave();
		save.formation_positions.push({
			...save.formation_positions[1]!,
			id: ids.sale,
			slot_code: 'DC',
			position_group: 'Centre-Back',
			in_possession_role: 'Advanced Centre-Back',
			out_of_possession_role: 'Centre-Back'
		});
		expect(sizeRejections(save).map((r) => r.message)).toEqual([
			expect.stringContaining('has 12 positions')
		]);
	});

	it('refuses a formation with no positions at all', () => {
		const save = soundSave();
		save.formations.push({ ...save.formations[0]!, id: ids.otherClub, name: '4-4-2' });
		expect(sizeRejections(save)).toMatchObject([{ id: ids.otherClub, label: '4-4-2' }]);
		expect(sizeRejections(save)[0]!.message).toContain('has 0 positions');
	});

	it('refuses eleven with no goalkeeper', () => {
		const save = soundSave();
		save.depth_slots = [];
		const keeper = save.formation_positions[0]!;
		keeper.slot_code = 'DC';
		keeper.position_group = 'Centre-Back';
		keeper.in_possession_role = 'Advanced Centre-Back';
		keeper.out_of_possession_role = 'Centre-Back';
		expect(validateSaveBundle(save)).toEqual([
			expect.objectContaining({
				rule: 'formation_size',
				message: expect.stringContaining('has eleven positions but no goalkeeper')
			})
		]);
	});

	it('is judged per formation', () => {
		const save = soundSave();
		const other = '00000000-0000-4000-8000-0000000000f0';
		save.formations.push({ ...save.formations[0]!, id: other, name: 'Copy' });
		save.formation_positions.push(
			...save.formation_positions.map((p, n) => ({
				...p,
				id: `00000000-0000-4000-8000-0000000000f${n.toString(16)}`,
				formation_id: other
			}))
		);
		expect(sizeRejections(save)).toEqual([]);
	});
});
