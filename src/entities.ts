/**
 * The glossary's entities, as Zod schemas with the TypeScript types derived
 * from them — one definition per entity, not a schema beside a hand-written
 * interface that can drift from it.
 *
 * ## Field naming follows the DDL
 *
 * Fields are `snake_case`, exactly as the server's columns are. The glossary's
 * standing invariant is that "neither side's shape may be one the other cannot
 * mirror closely", and a camelCase mirror would put a translation layer
 * between the two halves that nothing in the design asks for.
 *
 * **Client ticket 05 (the storage interface contract) owns this choice and may
 * overturn it.** It is recorded here because the package could not be built
 * without picking one, and pre-1.0 it is a rename behind one module.
 *
 * ## What is deliberately absent
 *
 * - **`user_id`.** Ownership is Group C — the server's authorisation layer —
 *   and a local save has no user at all. The API adds the column; the domain
 *   record does not carry it.
 * - **Reference-data validity.** A slot code or role being real is checked
 *   against `./catalogue` by the Group A and Group B validators, not by these
 *   schemas, so an entity schema stays usable for a record the catalogue has
 *   not been consulted for yet.
 * - **`created_at` / `updated_at` are optional.** The server sets them. A
 *   record created locally has not been stamped yet.
 *
 * ## `version` marks persistence
 *
 * Every entity except `player_position` carries an optional `version`: the
 * row version server ADR 0006 issues, and the local implementation issues the
 * same way (client ADR 0002 section 7). **Its presence means the row has been
 * persisted.** A record without one is a create; a record with one names the
 * base version an update or delete is conditional on. `player_position` has no
 * version because the player's own version guards the set.
 *
 * `revision` is not an entity field. It belongs to the save as a whole and
 * sits beside the graph on `LoadedSave` (see `./storage.js`).
 */
import { z } from 'zod';
import {
	availabilitySchema,
	contractTypeSchema,
	currentAbilityScaleSchema,
	gameLabelSchema,
	homegrownStatusSchema,
	hierarchySchema,
	ownershipSchema,
	prioritySchema,
	saveTypeSchema,
	wagePeriodSchema
} from './vocabularies.js';
import {
	countSchema,
	currencyCodeSchema,
	dateSchema,
	moneySchema,
	nonEmptyTextSchema,
	starsSchema,
	timestampSchema,
	uuidSchema
} from './scalars.js';
import { playingTimeCategorySchema } from './catalogue/index.js';

/** A server-issued row version: 1 on create, plus one on every write. */
export const versionSchema = z.number().int().min(1, { error: 'A version starts at 1.' });

const stamps = {
	version: versionSchema.optional(),
	created_at: timestampSchema.optional(),
	updated_at: timestampSchema.optional()
};

/**
 * A manager profile — the root of everything a user owns. An account user may
 * hold any number; a local user has exactly one.
 */
export const saveSchema = z.object({
	id: uuidSchema,
	manager_name: nonEmptyTextSchema,
	save_type: saveTypeSchema,
	game_label: gameLabelSchema,
	/** A stored pointer, set explicitly rather than derived. */
	active_club_id: uuidSchema.nullable().default(null),
	// `is_active` is not a field of the save (server ADR 0009 section 4): the
	// active save is a per-user pointer, reported on `SaveSummary`.
	/** Presentational. No amount is converted and no arithmetic depends on it. */
	display_currency: currencyCodeSchema.default('GBP'),
	...stamps
});
export type Save = z.infer<typeof saveSchema>;

/**
 * A club managed within a save, with tenure dates rather than a run of
 * seasons. Leaving a club does not delete it.
 */
export const clubSchema = z
	.object({
		id: uuidSchema,
		save_id: uuidSchema,
		name: nonEmptyTextSchema,
		/** The club's current league; the league played *per season* is on the season. */
		league_name: z.string().nullable().default(null),
		tenure_start: dateSchema,
		/** Open means still in post. */
		tenure_end: dateSchema.nullable().default(null),
		active_season_id: uuidSchema.nullable().default(null),
		active_formation_id: uuidSchema.nullable().default(null),
		...stamps
	})
	.refine((club) => club.tenure_end === null || club.tenure_end >= club.tenure_start, {
		error: 'Tenure cannot end before it starts.',
		path: ['tenure_end']
	});
export type Club = z.infer<typeof clubSchema>;

/**
 * A label plus a real date range, never a derived one. Belongs to a club: the
 * same label may appear under two clubs, and seasons at different clubs may
 * overlap. Registration limits and the wage budget are scoped here, not to the
 * club, so a past season keeps the rules it was played under.
 */
export const seasonSchema = z
	.object({
		id: uuidSchema,
		club_id: uuidSchema,
		/** Free text — season naming differs by country. */
		label: nonEmptyTextSchema,
		start_date: dateSchema,
		end_date: dateSchema,
		league_name: z.string().nullable().default(null),

		wage_budget: moneySchema.nullable().default(null),
		wage_budget_period: wagePeriodSchema.nullable().default(null),

		squad_max: countSchema.nullable().default(null),
		foreign_player_max: countSchema.nullable().default(null),
		homegrown_nation_min: countSchema.nullable().default(null),
		homegrown_club_min: countSchema.nullable().default(null),
		loaned_in_max: countSchema.nullable().default(null),
		loaned_out_max: countSchema.nullable().default(null),

		counts_u21: z.boolean().default(true),
		counts_u18: z.boolean().default(true),
		counts_loaned_out: z.boolean().default(true),
		counts_youth_contract: z.boolean().default(true),
		counts_amateur_contract: z.boolean().default(true),
		...stamps
	})
	.refine((season) => season.end_date >= season.start_date, {
		error: 'A season cannot end before it starts.',
		path: ['end_date']
	})
	.refine((season) => (season.wage_budget === null) === (season.wage_budget_period === null), {
		error: 'A wage budget must record the period FM reported it in.',
		path: ['wage_budget_period']
	});
export type Season = z.infer<typeof seasonSchema>;

/**
 * A player's fields with no cross-field rules — the object `playerSchema`
 * refines. Exported because Zod 4 refuses `.pick()` on a refined object, and
 * the canonical import row (`./import-format`, server ADR 0008 §3) is derived
 * from these fields rather than written beside them.
 */
export const playerFieldsSchema = z.object({
	id: uuidSchema,
	club_id: uuidSchema,
	name: nonEmptyTextSchema,
	age: z.number().int().min(14).max(50).nullable().default(null),
	/**
	 * A nation code from the catalogue's `NATIONS`: ISO 3166-1 alpha-2, plus
	 * `XK` and the four home nations as `GB-ENG`/`GB-SCT`/`GB-WLS`/`GB-NIR`,
	 * never `GB` (server ADR 0008 §9, client ADR 0013). Being a *known* code is
	 * checked by the Group A validator, like a slot code.
	 */
	nationality: z.string().nullable().default(null),
	/** A slot code; checked against the catalogue by the Group A validator. */
	best_position: z.string().nullable().default(null),
	/**
	 * FM's suggested role, abbreviated (`NGK`, `CHF`). Unchecked text: the
	 * catalogue holds only full role names, so there is no
	 * abbreviation-to-role mapping to validate against (server ADR 0002).
	 */
	best_role: z.string().nullable().default(null),

	/** Required, and never without its scale. */
	current_ability_stars: starsSchema,
	current_ability_scale: currentAbilityScaleSchema,
	/** Potential is a range, always on the first-team scale — hence no scale field. */
	potential_floor: starsSchema,
	potential_ceiling: starsSchema,

	contract_expiry: dateSchema.nullable().default(null),
	contract_type: contractTypeSchema.default('full_time'),
	/**
	 * FM's agreed playing time, as a code from the catalogue's
	 * `PLAYING_TIME_CATEGORIES`. Whether it fits the player's best position —
	 * a goalkeeper's list or an outfield player's — is checked by the Group A
	 * validator, since it needs both fields.
	 */
	playing_time: playingTimeCategorySchema.nullable().default(null),
	ownership: ownershipSchema.default('owned'),
	homegrown_status: homegrownStatusSchema.default('none'),
	/**
	 * Whether FM counts the player against the league's foreign player limit,
	 * as FM reports it on the registration screen (client ADR 0021). **Not
	 * derived from nationality**: the rule is the league's, and FM has already
	 * applied it. `null` is unknown — never read as `false`.
	 */
	counts_as_foreign: z.boolean().nullable().default(null),
	availability: availabilitySchema.default('available'),
	availability_note: z.string().nullable().default(null),

	transfer_value_low: moneySchema.nullable().default(null),
	transfer_value_high: moneySchema.nullable().default(null),
	/** `null` means **no wage** — amateur, some youth contracts — and is not `0`. */
	wage_amount: moneySchema.nullable().default(null),
	wage_period: wagePeriodSchema.nullable().default(null),

	hierarchy: hierarchySchema.default('other'),
	notes: z.string().nullable().default(null),
	...stamps
});

/**
 * First-class and club-scoped. A player exists independently of any formation
 * — the point of the rebuild — so nothing on the formation side owns one.
 */
export const playerSchema = playerFieldsSchema
	.refine((player) => player.potential_ceiling >= player.potential_floor, {
		error: 'Potential cannot have a ceiling below its floor.',
		path: ['potential_ceiling']
	})
	.refine(
		(player) => (player.transfer_value_low === null) === (player.transfer_value_high === null),
		{
			error: 'A transfer value needs both ends of the range.',
			path: ['transfer_value_high']
		}
	)
	.refine(
		(player) =>
			player.transfer_value_low === null ||
			player.transfer_value_high === null ||
			player.transfer_value_high >= player.transfer_value_low,
		{
			error: 'A transfer value cannot have a high below its low.',
			path: ['transfer_value_high']
		}
	)
	.refine((player) => (player.wage_amount === null) === (player.wage_period === null), {
		error: 'A wage must record the period FM reported it in.',
		path: ['wage_period']
	});
export type Player = z.infer<typeof playerSchema>;

/**
 * Set membership, not an entity: no UUID and no `updated_at`, because a row is
 * present or absent and there is no state for last-write-wins to arbitrate. A
 * player's position set travels with the player, replaced wholesale.
 */
export const playerPositionSchema = z.object({
	player_id: uuidSchema,
	/** A slot code with a side — `D (RC), WB (R)` expands to `{DCR, DCL, WBR}`. */
	slot_code: z.string()
});
export type PlayerPosition = z.infer<typeof playerPositionSchema>;

/** A named depth chart, club-scoped, shown as a tab. */
export const formationSchema = z.object({
	id: uuidSchema,
	club_id: uuidSchema,
	name: nonEmptyTextSchema,
	/** Tab order. */
	sort_order: z.number().int().default(0),
	...stamps
});
export type Formation = z.infer<typeof formationSchema>;

/**
 * One slot code within a formation, carrying its configured depth and its two
 * roles. `position_group` is pinned to the slot code, and the roles to the
 * group — enforced by the Group B validator and by composite foreign keys.
 */
export const formationPositionSchema = z.object({
	id: uuidSchema,
	formation_id: uuidSchema,
	slot_code: z.string(),
	position_group: z.string(),
	/** How many ranked slots to draw. */
	depth: z.number().int().min(1).max(10).default(2),
	in_possession_role: z.string().nullable().default(null),
	out_of_possession_role: z.string().nullable().default(null),
	sort_order: z.number().int().default(0),
	...stamps
});
export type FormationPosition = z.infer<typeof formationPositionSchema>;

/**
 * A (formation position, rank) coordinate — rank 1 is first choice. A slot
 * exists in the data only when **filled**; an unfilled slot is the absence of
 * a row, and the configured depth says how many the UI draws.
 */
export const depthSlotSchema = z.object({
	id: uuidSchema,
	formation_position_id: uuidSchema,
	player_id: uuidSchema,
	rank: z.number().int().min(1, { error: 'Rank 1 is first choice; there is no rank 0.' }),
	...stamps
});
export type DepthSlot = z.infer<typeof depthSlotSchema>;

/** One per season. Holds a sell list of existing players and a buy list of targets. */
export const transferPlanSchema = z.object({
	id: uuidSchema,
	season_id: uuidSchema,
	notes: z.string().nullable().default(null),
	...stamps
});
export type TransferPlan = z.infer<typeof transferPlanSchema>;

/** A sell-list entry: an existing player, with a priority. */
export const transferPlanSaleSchema = z.object({
	id: uuidSchema,
	plan_id: uuidSchema,
	player_id: uuidSchema,
	priority: prioritySchema.default('medium'),
	notes: z.string().nullable().default(null),
	...stamps
});
export type TransferPlanSale = z.infer<typeof transferPlanSaleSchema>;

/**
 * A target's free-text name: optional, trimmed, and **blank stored as `null`**,
 * so "no name" has one spelling rather than `null`, `''` and `'  '`.
 */
const targetNameSchema = z
	.string()
	.trim()
	.nullable()
	.default(null)
	.transform((name) => (name === '' ? null : name));

/**
 * A buy-list entry: a name, a position, or both — a target need not be a named
 * player (client ADR 0023 §3) — with a role, a priority and notes. When signed
 * it is marked signed and **kept**, linked to the player it produced — and it
 * stays signed even if that player is later deleted, which is why `signed_at`
 * is not derived from the link.
 *
 * Name it with `targetDisplay`, never by reading `name` directly.
 */
export const transferPlanTargetSchema = z
	.object({
		id: uuidSchema,
		plan_id: uuidSchema,
		name: targetNameSchema,
		position_group: z.string().nullable().default(null),
		in_possession_role: z.string().nullable().default(null),
		priority: prioritySchema.default('medium'),
		notes: z.string().nullable().default(null),
		signed_at: dateSchema.nullable().default(null),
		signed_player_id: uuidSchema.nullable().default(null),
		...stamps
	})
	.refine((target) => target.name !== null || target.position_group !== null, {
		// Mirrors `check (name is not null or position_group is not null)`.
		error: 'A target needs a name or a position.',
		path: ['name']
	})
	.refine((target) => target.signed_player_id === null || target.signed_at !== null, {
		error: 'A target linked to a player must record when it was signed.',
		path: ['signed_at']
	});
export type TransferPlanTarget = z.infer<typeof transferPlanTargetSchema>;

/** What a target is named by: the fields `targetDisplay` reads. */
export type TargetDisplayFields = Pick<
	TransferPlanTarget,
	'name' | 'position_group' | 'in_possession_role'
>;

/**
 * How a target reads wherever it is named — the buy list, the *Sign a player*
 * picker, the confirm when Advance Season is undone (client ADR 0023 §3), and
 * any message the server writes about one, so both halves say the same thing.
 *
 * Its name if it has one, otherwise its position: the group, then the role if
 * one is set — `Centre-Back · Ball-Playing Centre-Back`. A named target is its
 * name alone; the role is not appended to it.
 *
 * A target with neither name nor group fails the schema, so the last fallback
 * is only reachable for a record that has not been validated.
 */
export function targetDisplay(target: TargetDisplayFields): string {
	const name = target.name?.trim();
	if (name) return name;
	const group = target.position_group?.trim();
	if (!group) return 'Unnamed target';
	const role = target.in_possession_role?.trim();
	return role ? `${group} · ${role}` : group;
}

/** Every entity schema, keyed by the entity name the rejection shape reports. */
export const ENTITY_SCHEMAS = {
	save: saveSchema,
	club: clubSchema,
	season: seasonSchema,
	player: playerSchema,
	player_position: playerPositionSchema,
	formation: formationSchema,
	formation_position: formationPositionSchema,
	depth_slot: depthSlotSchema,
	transfer_plan: transferPlanSchema,
	transfer_plan_sale: transferPlanSaleSchema,
	transfer_plan_target: transferPlanTargetSchema
} as const;

/** The entity names, used verbatim in rejections and in the glossary. */
export type EntityName = keyof typeof ENTITY_SCHEMAS;
export const ENTITY_NAMES = Object.keys(ENTITY_SCHEMAS) as [EntityName, ...EntityName[]];

/**
 * A whole save, as the upload and the import review screen see it — the unit
 * every Group B invariant is checked against, because "one save is enough" is
 * what makes those rules shareable rather than server-only.
 */
export const saveBundleSchema = z.object({
	save: saveSchema,
	clubs: z.array(clubSchema).default([]),
	seasons: z.array(seasonSchema).default([]),
	players: z.array(playerSchema).default([]),
	player_positions: z.array(playerPositionSchema).default([]),
	formations: z.array(formationSchema).default([]),
	formation_positions: z.array(formationPositionSchema).default([]),
	depth_slots: z.array(depthSlotSchema).default([]),
	transfer_plans: z.array(transferPlanSchema).default([]),
	transfer_plan_sales: z.array(transferPlanSaleSchema).default([]),
	transfer_plan_targets: z.array(transferPlanTargetSchema).default([])
});
export type SaveBundle = z.infer<typeof saveBundleSchema>;
