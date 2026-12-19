/**
 * The closed, app-owned vocabularies.
 *
 * Each one is defined **once**, as an `as const` array, and both the Zod schema
 * and the TypeScript type are derived from it. Nothing in this package — and
 * nothing in either consumer — may re-spell these values.
 *
 * Why one spelling matters: server ADR 0002 stores every one of these as
 * **checked text** rather than a Postgres enum, so the spellings have to match
 * the database forever. `test/vocabularies-match-ddl.test.ts` diffs these
 * arrays against the DDL's `check (… in (…))` clauses, and that test is the
 * only place the drift is catchable.
 *
 * External vocabularies — slot codes, roles, playing-time categories,
 * countries — are *not* here. They are owned by the game or by ISO, live in
 * reference tables, and reach this package through `./catalogue` — which is
 * where `PLAYING_TIME_CATEGORIES` lives, though it is shaped like these.
 *
 * Array order follows the DDL's order, so the drift test can compare exactly
 * rather than as sets.
 */
import { z } from 'zod'

/** `saves.save_type` — chosen at setup; controls whether club switching is shown. */
export const SAVE_TYPES = ['single_club', 'journeyman'] as const
export type SaveType = (typeof SAVE_TYPES)[number]
export const saveTypeSchema = z.enum(SAVE_TYPES)

/** `saves.game_label` — a label only. The role catalogue is identical in both. */
export const GAME_LABELS = ['FM26', 'FM27'] as const
export type GameLabel = (typeof GAME_LABELS)[number]
export const gameLabelSchema = z.enum(GAME_LABELS)

/**
 * `players.wage_period` and `seasons.wage_budget_period` — the period FM
 * reported the figure in. One vocabulary, two columns: a displayed figure is
 * never ambiguous because the period travels with the amount.
 */
export const WAGE_PERIODS = ['per_week', 'per_annum'] as const
export type WagePeriod = (typeof WAGE_PERIODS)[number]
export const wagePeriodSchema = z.enum(WAGE_PERIODS)

/**
 * `players.current_ability_scale` — the scale the stars were measured against.
 * A youth-scaled 3.5★ and a first-team 3.5★ describe very different players,
 * which is why an ability never exists without its scale.
 */
export const CURRENT_ABILITY_SCALES = ['first_team', 'youth'] as const
export type CurrentAbilityScale = (typeof CURRENT_ABILITY_SCALES)[number]
export const currentAbilityScaleSchema = z.enum(CURRENT_ABILITY_SCALES)

/** `players.contract_type` — the registration counter branches on these. */
export const CONTRACT_TYPES = ['youth', 'amateur', 'part_time', 'full_time'] as const
export type ContractType = (typeof CONTRACT_TYPES)[number]
export const contractTypeSchema = z.enum(CONTRACT_TYPES)

/** `players.ownership` — depth-risk rules branch on `loaned_out`. */
export const OWNERSHIPS = ['owned', 'on_loan', 'loaned_out'] as const
export type Ownership = (typeof OWNERSHIPS)[number]
export const ownershipSchema = z.enum(OWNERSHIPS)

/** `players.homegrown_status` — the registration counter branches on these. */
export const HOMEGROWN_STATUSES = ['trained_at_club', 'trained_in_country', 'none'] as const
export type HomegrownStatus = (typeof HOMEGROWN_STATUSES)[number]
export const homegrownStatusSchema = z.enum(HOMEGROWN_STATUSES)

/** `players.availability`. */
export const AVAILABILITIES = ['available', 'injured', 'long_term_absent'] as const
export type Availability = (typeof AVAILABILITIES)[number]
export const availabilitySchema = z.enum(AVAILABILITIES)

/** `players.hierarchy` — FM's squad hierarchy. */
export const HIERARCHIES = ['team_leader', 'highly_influential', 'influential', 'other'] as const
export type Hierarchy = (typeof HIERARCHIES)[number]
export const hierarchySchema = z.enum(HIERARCHIES)

/**
 * `transfer_plan_sales.priority` and `transfer_plan_targets.priority`.
 * Invented values: the design note says targets carry priorities without
 * enumerating them (server ADR 0002, *Consequences*).
 */
export const PRIORITIES = ['high', 'medium', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]
export const prioritySchema = z.enum(PRIORITIES)

/**
 * Every closed vocabulary, keyed by the **DDL column name** that checks it.
 *
 * The drift test walks this registry, so a vocabulary added here without a
 * matching `check (… in (…))` in the DDL fixture fails the build — and a
 * vocabulary added to the DDL and not here fails it too.
 */
export const VOCABULARIES = {
  save_type: SAVE_TYPES,
  game_label: GAME_LABELS,
  wage_period: WAGE_PERIODS,
  current_ability_scale: CURRENT_ABILITY_SCALES,
  contract_type: CONTRACT_TYPES,
  ownership: OWNERSHIPS,
  homegrown_status: HOMEGROWN_STATUSES,
  availability: AVAILABILITIES,
  hierarchy: HIERARCHIES,
  priority: PRIORITIES,
} as const satisfies Record<string, readonly [string, ...string[]]>

export type VocabularyName = keyof typeof VOCABULARIES

/**
 * DDL columns that check a vocabulary under a different column name.
 * `seasons.wage_budget_period` is the same vocabulary as `players.wage_period`;
 * it is not a second spelling of it.
 */
export const VOCABULARY_COLUMN_ALIASES = {
  wage_budget_period: 'wage_period',
  expected_wage_period: 'wage_period',
} as const satisfies Record<string, VocabularyName>
