/**
 * **Group B — one save is enough.**
 *
 * The cross-entity invariants. The non-obvious half of client ADR 0001: these
 * *look* like server work and are not, because a local user holds a complete
 * save in the browser and can therefore apply every one of them. Local mode is
 * not a degraded validator.
 *
 * The rules, each with the DDL constraint it reports for:
 *
 * - a depth slot pointing at a player who is in the club
 *   — `foreign key (player_id, club_id) references players (id, club_id)`
 * - a formation position using roles valid for its position group
 *   — `foreign key (position_group, role) references …_roles (position_group, name)`
 * - a signed target pointing at a real player record
 *   — `foreign key (signed_player_id, club_id) references players (id, club_id)`
 * - a player never holding two ranks within one formation position
 *   — `unique (formation_position_id, player_id)`, and `unique (…, rank)`
 * - a formation position's filled ranks running 1..n with no gaps
 *   — no DDL constraint can say this; the package is its only home
 *   (client ADR 0007)
 * - a formation having exactly eleven positions, one of them `GK`
 *   — no DDL constraint can say this either (client ADR 0019 §5)
 * - seasons within one club not overlapping
 *   — the `exclude using gist` constraint
 * - the active club, season and formation pointers staying inside their parent
 *   — the composite foreign keys on those three columns
 *
 * Group C — ownership of a save, the per-user storage cap, uniqueness across a
 * user's saves, rate limits — is **not** here and never will be: it needs a
 * session, so it lives in the API's authorisation layer.
 */
import { isInPossessionRole, isOutOfPossessionRole } from '../catalogue/index.js';
import { targetDisplay, type SaveBundle } from '../entities.js';
import { rejection, type Rejection } from '../rejection.js';

/** How many positions every formation has: FM never fields a tactic of any other size. */
export const FORMATION_SIZE = 11;

function overlaps(
	a: { start_date: string; end_date: string },
	b: { start_date: string; end_date: string }
): boolean {
	// Inclusive on both ends, matching `daterange(start_date, end_date, '[]')`.
	return a.start_date <= b.end_date && b.start_date <= a.end_date;
}

/**
 * Check every Group B invariant against a whole save.
 *
 * Takes a bundle whose records have already passed Group A, and reports what
 * no single record could reveal. Returns an empty list when the save is sound.
 */
export function validateSaveBundle(bundle: SaveBundle): readonly Rejection[] {
	const found: Rejection[] = [];

	const clubIds = new Set(bundle.clubs.map((club) => club.id));
	const playerClub = new Map(bundle.players.map((player) => [player.id, player.club_id]));
	const playerName = new Map(bundle.players.map((player) => [player.id, player.name]));
	const formationClub = new Map(
		bundle.formations.map((formation) => [formation.id, formation.club_id])
	);
	const seasonClub = new Map(bundle.seasons.map((season) => [season.id, season.club_id]));
	const positionById = new Map(
		bundle.formation_positions.map((position) => [position.id, position])
	);

	// --- clubs belong to the save ------------------------------------------
	for (const [index, club] of bundle.clubs.entries()) {
		if (club.save_id !== bundle.save.id) {
			found.push(
				rejection(
					{ entity: 'club', id: club.id, label: club.name, index },
					'missing_parent',
					'This club belongs to a different save.',
					['save_id']
				)
			);
		}
	}

	// --- seasons: a real club, and no overlap within one club ---------------
	for (const [index, season] of bundle.seasons.entries()) {
		const context = { entity: 'season' as const, id: season.id, label: season.label, index };
		if (!clubIds.has(season.club_id)) {
			found.push(
				rejection(context, 'missing_parent', 'This season names a club that is not in the save.', [
					'club_id'
				])
			);
		}
	}
	const seasonsByClub = new Map<string, typeof bundle.seasons>();
	for (const season of bundle.seasons) {
		seasonsByClub.set(season.club_id, [...(seasonsByClub.get(season.club_id) ?? []), season]);
	}
	for (const seasons of seasonsByClub.values()) {
		for (let i = 0; i < seasons.length; i += 1) {
			for (let j = i + 1; j < seasons.length; j += 1) {
				const a = seasons[i];
				const b = seasons[j];
				if (a === undefined || b === undefined) continue;
				if (overlaps(a, b)) {
					found.push(
						rejection(
							{ entity: 'season', id: b.id, label: b.label, index: null },
							'duplicate',
							`${b.label} overlaps ${a.label} at the same club. Seasons at one club may not overlap.`,
							['start_date']
						)
					);
				}
			}
		}
	}

	// --- players belong to a club in the save -------------------------------
	for (const [index, player] of bundle.players.entries()) {
		if (!clubIds.has(player.club_id)) {
			found.push(
				rejection(
					{ entity: 'player', id: player.id, label: player.name, index },
					'missing_parent',
					'This player names a club that is not in the save.',
					['club_id']
				)
			);
		}
	}

	// --- a player's position set travels with the player --------------------
	for (const [index, position] of bundle.player_positions.entries()) {
		if (!playerClub.has(position.player_id)) {
			found.push(
				rejection(
					{ entity: 'player_position', id: null, label: position.slot_code, index },
					'missing_parent',
					'This position names a player who is not in the save.',
					['player_id']
				)
			);
		}
	}

	// --- formations and their positions -------------------------------------
	for (const [index, formation] of bundle.formations.entries()) {
		if (!clubIds.has(formation.club_id)) {
			found.push(
				rejection(
					{ entity: 'formation', id: formation.id, label: formation.name, index },
					'missing_parent',
					'This formation names a club that is not in the save.',
					['club_id']
				)
			);
		}
	}

	const slotCodesPerFormation = new Map<string, Set<string>>();
	for (const [index, position] of bundle.formation_positions.entries()) {
		const context = {
			entity: 'formation_position' as const,
			id: position.id,
			label: position.slot_code,
			index
		};

		if (!formationClub.has(position.formation_id)) {
			found.push(
				rejection(
					context,
					'missing_parent',
					'This position names a formation that is not in the save.',
					['formation_id']
				)
			);
		}

		// Roles are constrained to those valid for the position's group, and a
		// role's identity is (position group, name) — the same name under
		// another group is a different role.
		if (
			position.in_possession_role !== null &&
			!isInPossessionRole(position.position_group, position.in_possession_role)
		) {
			found.push(
				rejection(
					context,
					'role_not_valid_for_position',
					`${position.in_possession_role} is not an in-possession role for ${position.position_group}.`,
					['in_possession_role']
				)
			);
		}
		if (
			position.out_of_possession_role !== null &&
			!isOutOfPossessionRole(position.position_group, position.out_of_possession_role)
		) {
			found.push(
				rejection(
					context,
					'role_not_valid_for_position',
					`${position.out_of_possession_role} is not an out-of-possession role for ${position.position_group}.`,
					['out_of_possession_role']
				)
			);
		}

		// `unique (formation_id, slot_code)` — each slot code once per formation.
		const seen = slotCodesPerFormation.get(position.formation_id) ?? new Set<string>();
		if (seen.has(position.slot_code)) {
			found.push(
				rejection(context, 'duplicate', `${position.slot_code} appears twice in this formation.`, [
					'slot_code'
				])
			);
		}
		seen.add(position.slot_code);
		slotCodesPerFormation.set(position.formation_id, seen);
	}

	// A formation is exactly eleven positions, one of them the keeper (client
	// ADR 0019 §5). Judged on the end state, so a shape change made as one
	// batch — some positions deleted, others created — passes, while no batch
	// may leave ten or twelve. Two keepers is already a duplicate slot code
	// (`unique (formation_id, slot_code)`), so only "no GK" needs a check. The
	// formation's name rides in the label, so the message says only the count.
	const positionsPerFormation = new Map<string, { count: number; keeper: boolean }>();
	for (const position of bundle.formation_positions) {
		const tally = positionsPerFormation.get(position.formation_id) ?? { count: 0, keeper: false };
		tally.count += 1;
		if (position.slot_code === 'GK') tally.keeper = true;
		positionsPerFormation.set(position.formation_id, tally);
	}
	for (const [index, formation] of bundle.formations.entries()) {
		const { count, keeper } = positionsPerFormation.get(formation.id) ?? {
			count: 0,
			keeper: false
		};
		if (count === FORMATION_SIZE && keeper) continue;
		const counted =
			count === FORMATION_SIZE
				? 'This formation has eleven positions but no goalkeeper.'
				: `This formation has ${count} ${count === 1 ? 'position' : 'positions'}.`;
		found.push(
			rejection(
				{ entity: 'formation', id: formation.id, label: formation.name, index },
				'formation_size',
				`${counted} A formation needs exactly eleven positions, one of them the goalkeeper.`
			)
		);
	}

	// --- depth slots: the heart of Group B ----------------------------------
	const playersPerPosition = new Map<string, Set<string>>();
	const ranksPerPosition = new Map<string, Set<number>>();
	for (const [index, slot] of bundle.depth_slots.entries()) {
		const label = playerName.get(slot.player_id) ?? null;
		const context = { entity: 'depth_slot' as const, id: slot.id, label, index };
		const position = positionById.get(slot.formation_position_id);

		if (position === undefined) {
			found.push(
				rejection(
					context,
					'missing_parent',
					'This slot names a formation position that is not in the save.',
					['formation_position_id']
				)
			);
		}

		const slotPlayerClub = playerClub.get(slot.player_id);
		if (slotPlayerClub === undefined) {
			found.push(
				rejection(context, 'missing_parent', 'This slot names a player who is not in the save.', [
					'player_id'
				])
			);
		} else if (position !== undefined) {
			const positionClub = formationClub.get(position.formation_id);
			if (positionClub !== undefined && positionClub !== slotPlayerClub) {
				found.push(
					rejection(context, 'wrong_club', 'A depth slot cannot hold a player from another club.', [
						'player_id'
					])
				);
			}
		}

		// `unique (formation_position_id, player_id)` — "may not appear twice
		// within one position". Occupying slots at several positions within one
		// formation stays legal precisely because this is scoped to the position.
		const players = playersPerPosition.get(slot.formation_position_id) ?? new Set<string>();
		if (players.has(slot.player_id)) {
			found.push(
				rejection(
					context,
					'duplicate',
					'This player already holds a rank at this position; a player may not appear twice within one position.',
					['player_id']
				)
			);
		}
		players.add(slot.player_id);
		playersPerPosition.set(slot.formation_position_id, players);

		// `unique (formation_position_id, rank)` — one player per depth rank.
		const ranks = ranksPerPosition.get(slot.formation_position_id) ?? new Set<number>();
		if (ranks.has(slot.rank)) {
			found.push(
				rejection(context, 'duplicate', `Rank ${slot.rank} at this position is already taken.`, [
					'rank'
				])
			);
		}
		ranks.add(slot.rank);
		ranksPerPosition.set(slot.formation_position_id, ranks);

		// The configured depth says how many slots the UI draws.
		if (position !== undefined && slot.rank > position.depth) {
			found.push(
				rejection(
					context,
					'duplicate',
					`Rank ${slot.rank} is beyond the ${position.depth} slots configured for this position.`,
					['rank']
				)
			);
		}
	}

	// Ranks have no gaps (client ADR 0007): within one formation position the
	// filled ranks are exactly 1..n. A drop inserts and a removal closes up, so
	// a gapped chart is a bug in whatever wrote it — refused, never rendered.
	// Reported once per position, on the slot sitting past the first gap.
	for (const [positionId, ranks] of ranksPerPosition) {
		let expected = 1;
		while (ranks.has(expected)) expected += 1;
		const beyond = [...ranks].filter((rank) => rank > expected).sort((a, b) => a - b)[0];
		if (beyond === undefined) continue;
		const index = bundle.depth_slots.findIndex(
			(slot) => slot.formation_position_id === positionId && slot.rank === beyond
		);
		const slot = bundle.depth_slots[index];
		found.push(
			rejection(
				{
					entity: 'depth_slot',
					id: slot?.id ?? null,
					label: slot === undefined ? null : (playerName.get(slot.player_id) ?? null),
					index: index === -1 ? null : index
				},
				'rank_gap',
				`Rank ${expected} at this position is empty but rank ${beyond} is filled. Ranks run from 1 with no gaps.`,
				['rank']
			)
		);
	}

	// --- transfer plans, sales and targets ----------------------------------
	const plansBySeason = new Set<string>();
	const planIds = new Set(bundle.transfer_plans.map((plan) => plan.id));
	for (const [index, plan] of bundle.transfer_plans.entries()) {
		const context = { entity: 'transfer_plan' as const, id: plan.id, label: null, index };
		if (!seasonClub.has(plan.season_id)) {
			found.push(
				rejection(context, 'missing_parent', 'This plan names a season that is not in the save.', [
					'season_id'
				])
			);
		}
		// `unique (season_id)` — one plan per season.
		if (plansBySeason.has(plan.season_id)) {
			found.push(
				rejection(context, 'duplicate', 'That season already has a transfer plan.', ['season_id'])
			);
		}
		plansBySeason.add(plan.season_id);
	}

	const salesPerPlan = new Map<string, Set<string>>();
	for (const [index, sale] of bundle.transfer_plan_sales.entries()) {
		const context = {
			entity: 'transfer_plan_sale' as const,
			id: sale.id,
			label: playerName.get(sale.player_id) ?? null,
			index
		};
		if (!planIds.has(sale.plan_id)) {
			found.push(
				rejection(context, 'missing_parent', 'This entry names a plan that is not in the save.', [
					'plan_id'
				])
			);
		}
		if (!playerClub.has(sale.player_id)) {
			found.push(
				rejection(context, 'missing_parent', 'This entry names a player who is not in the save.', [
					'player_id'
				])
			);
		}
		const players = salesPerPlan.get(sale.plan_id) ?? new Set<string>();
		if (players.has(sale.player_id)) {
			found.push(
				rejection(context, 'duplicate', 'That player is already on this sell list.', ['player_id'])
			);
		}
		players.add(sale.player_id);
		salesPerPlan.set(sale.plan_id, players);
	}

	const signedPlayers = new Set<string>();
	for (const [index, target] of bundle.transfer_plan_targets.entries()) {
		const context = {
			entity: 'transfer_plan_target' as const,
			id: target.id,
			label: targetDisplay(target),
			index
		};
		if (!planIds.has(target.plan_id)) {
			found.push(
				rejection(context, 'missing_parent', 'This target names a plan that is not in the save.', [
					'plan_id'
				])
			);
		}
		if (
			target.position_group !== null &&
			target.in_possession_role !== null &&
			!isInPossessionRole(target.position_group, target.in_possession_role)
		) {
			found.push(
				rejection(
					context,
					'role_not_valid_for_position',
					`${target.in_possession_role} is not an in-possession role for ${target.position_group}.`,
					['in_possession_role']
				)
			);
		}
		if (target.signed_player_id !== null) {
			// A signed target points at a real player record — while that record
			// exists. The link is `on delete set null`, and `signed_at` survives
			// it, which is what keeps the record of what actually happened.
			if (!playerClub.has(target.signed_player_id)) {
				found.push(
					rejection(
						context,
						'missing_parent',
						'This target is signed to a player who is not in the save.',
						['signed_player_id']
					)
				);
			}
			// The partial unique index: one target per signed player.
			if (signedPlayers.has(target.signed_player_id)) {
				found.push(
					rejection(context, 'duplicate', 'Another target is already signed to that player.', [
						'signed_player_id'
					])
				);
			}
			signedPlayers.add(target.signed_player_id);
		}
	}

	// --- the three active pointers stay inside their parent ------------------
	if (bundle.save.active_club_id !== null && !clubIds.has(bundle.save.active_club_id)) {
		found.push(
			rejection(
				{ entity: 'save', id: bundle.save.id, label: bundle.save.manager_name, index: null },
				'dangling_pointer',
				'The active club is not a club in this save.',
				['active_club_id']
			)
		);
	}
	for (const [index, club] of bundle.clubs.entries()) {
		const context = { entity: 'club' as const, id: club.id, label: club.name, index };
		if (club.active_season_id !== null && seasonClub.get(club.active_season_id) !== club.id) {
			found.push(
				rejection(
					context,
					'dangling_pointer',
					"The active season is not one of this club's seasons.",
					['active_season_id']
				)
			);
		}
		if (
			club.active_formation_id !== null &&
			formationClub.get(club.active_formation_id) !== club.id
		) {
			found.push(
				rejection(
					context,
					'dangling_pointer',
					"The active formation is not one of this club's formations.",
					['active_formation_id']
				)
			);
		}
	}

	return found;
}
