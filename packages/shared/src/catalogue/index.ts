/**
 * The catalogue — the game's fixed reference data, shared by every user.
 *
 * 24 slot codes mapped to 10 position groups, 50 in-possession roles and 37
 * out-of-possession roles. Identical in FM26 and FM27, which is why the game
 * label is only a label. Never user data: it has no owner and it is read-only
 * to both halves.
 *
 * It also holds the **nations** (`nations.json`): ISO-based codes with FM's four
 * home nations, the list the `nationality` field is checked against — and the
 * **playing-time categories**, FM's agreed-playing-time statuses, which
 * `playing_time` is drawn from.
 *
 * `fm26-roles.json` lives here because both halves need it and it had no
 * version-controlled home before this package: the server seeds its reference
 * tables from it, and the client must bundle it because local mode has no
 * database.
 *
 * ## Two traps this accessor exists to encode
 *
 * 1. **The JSON's values are single-element arrays, not strings.**
 *    `slotCodeToPositionGroup.DC` is `['Centre-Back']`, not `'Centre-Back'`.
 *    Reading it as a string yields `undefined` field-by-field rather than
 *    failing, so it is unwrapped here, once.
 * 2. **A role is not identified by its name.** The 50 in-possession entries
 *    cover only 40 distinct names — `Winger` is a role of both `Wide Midfield`
 *    and `Winger`, and they are different roles. Identity is
 *    **(position group, role name)**, which is also the primary key of the
 *    server's role tables. Every lookup here therefore takes a position group.
 */
import { z } from 'zod'
import rolesJson from './fm26-roles.json' with { type: 'json' }
import nationsJson from './nations.json' with { type: 'json' }

/**
 * The raw JSON, exactly as it is seeded into the server's reference tables.
 *
 * **Amended from the recovered original**, in one respect: six slot codes are
 * renamed to FM's own spelling — `DMC`/`DMCL`/`DMCR` → `DM`/`DML`/`DMR` and
 * `STC`/`STCL`/`STCR` → `ST`/`STL`/`STR` (client ADR 0015 §4). Their groups
 * are unchanged, so the role tables, keyed by group, are as recovered.
 */
export const CATALOGUE_SOURCE: {
  readonly inPossessionRoles: Readonly<Record<string, readonly string[]>>
  readonly outOfPossessionRoles: Readonly<Record<string, readonly string[]>>
  readonly slotCodeToPositionGroup: Readonly<Record<string, readonly string[]>>
} = rolesJson

/** A position group — one of the 10 the slot codes map onto. */
export type PositionGroup = string & { readonly __brand?: 'PositionGroup' }
/** An FM slot code, with side: `GK`, `DCR`, `WBL`, `STL`. */
export type SlotCode = string & { readonly __brand?: 'SlotCode' }

/**
 * A role's identity: the pair, never the name alone.
 * Mirrors `primary key (position_group, name)` on the server's role tables.
 */
export interface RoleRef {
  readonly positionGroup: PositionGroup
  readonly name: string
}

function unwrapSingle(value: readonly string[], key: string): string {
  const [first, ...rest] = value
  if (first === undefined || rest.length > 0) {
    throw new Error(
      `catalogue: expected exactly one position group for slot code ${key}, got ${value.length}`,
    )
  }
  return first
}

const slotCodeEntries: ReadonlyArray<readonly [SlotCode, PositionGroup]> = Object.entries(
  CATALOGUE_SOURCE.slotCodeToPositionGroup,
).map(([code, groups]) => [code, unwrapSingle(groups, code)] as const)

/** Every slot code, in catalogue order (GK first, STL last). */
export const SLOT_CODES: readonly SlotCode[] = slotCodeEntries.map(([code]) => code)

/** Every position group, in catalogue order. */
export const POSITION_GROUPS: readonly PositionGroup[] = Object.keys(
  CATALOGUE_SOURCE.inPossessionRoles,
)

const slotCodeToGroup = new Map<string, PositionGroup>(slotCodeEntries)

/** The position group a slot code belongs to, or `undefined` if the code is unknown. */
export function positionGroupOf(slotCode: string): PositionGroup | undefined {
  return slotCodeToGroup.get(slotCode)
}

/** Is this a slot code the game defines? */
export function isSlotCode(value: string): value is SlotCode {
  return slotCodeToGroup.has(value)
}

/** Is this a position group the game defines? */
export function isPositionGroup(value: string): value is PositionGroup {
  return Object.hasOwn(CATALOGUE_SOURCE.inPossessionRoles, value)
}

/**
 * A base position: a slot code with its side folded away. One of the 14 a
 * player's **best position** may be (client ADR 0015 §5).
 */
export type BasePosition = SlotCode & { readonly __base?: true }

/**
 * The 14 base positions, in pitch order. A side slot (`DCR`, `STL`) is not one;
 * it folds into its centre with `baseOf`. A wide code (`DL`, `WBR`, `AML`) is
 * its own base — it has no centre to fold into.
 */
export const BASE_POSITIONS: readonly BasePosition[] = [
  'GK',
  'DL',
  'DC',
  'DR',
  'WBL',
  'WBR',
  'DM',
  'ML',
  'MC',
  'MR',
  'AML',
  'AMC',
  'AMR',
  'ST',
]

const basePositions = new Set<string>(BASE_POSITIONS)

/** Is this one of the 14 base positions? A side slot such as `DCR` is not. */
export function isBasePosition(value: string): value is BasePosition {
  return basePositions.has(value)
}

/**
 * The base position a slot code folds into: a side slot to its centre
 * (`DCR` → `DC`, `STL` → `ST`), a base position to itself. `undefined` for a
 * code the catalogue does not define.
 */
export function baseOf(slotCode: string): BasePosition | undefined {
  if (!isSlotCode(slotCode)) return undefined
  if (isBasePosition(slotCode)) return slotCode
  const centre = slotCode.slice(0, -1)
  return isBasePosition(centre) && positionGroupOf(centre) === positionGroupOf(slotCode)
    ? centre
    : undefined
}

/** The slot codes belonging to a position group, in catalogue order. */
export function slotCodesOf(positionGroup: string): readonly SlotCode[] {
  return slotCodeEntries.filter(([, group]) => group === positionGroup).map(([code]) => code)
}

/**
 * The in-possession roles valid for a position group, in catalogue order.
 * Empty for an unknown group — the caller decides whether that is a rejection.
 */
export function inPossessionRolesOf(positionGroup: string): readonly string[] {
  return CATALOGUE_SOURCE.inPossessionRoles[positionGroup] ?? []
}

/** The out-of-possession roles valid for a position group, in catalogue order. */
export function outOfPossessionRolesOf(positionGroup: string): readonly string[] {
  return CATALOGUE_SOURCE.outOfPossessionRoles[positionGroup] ?? []
}

/** Is `name` an in-possession role of `positionGroup`? Identity is the pair. */
export function isInPossessionRole(positionGroup: string, name: string): boolean {
  return inPossessionRolesOf(positionGroup).includes(name)
}

/** Is `name` an out-of-possession role of `positionGroup`? Identity is the pair. */
export function isOutOfPossessionRole(positionGroup: string, name: string): boolean {
  return outOfPossessionRolesOf(positionGroup).includes(name)
}

function refs(table: Readonly<Record<string, readonly string[]>>): readonly RoleRef[] {
  return Object.entries(table).flatMap(([positionGroup, names]) =>
    names.map((name) => ({ positionGroup, name })),
  )
}

/** All 50 in-possession roles as (position group, name) pairs. */
export const IN_POSSESSION_ROLES: readonly RoleRef[] = refs(CATALOGUE_SOURCE.inPossessionRoles)

/** All 37 out-of-possession roles as (position group, name) pairs. */
export const OUT_OF_POSSESSION_ROLES: readonly RoleRef[] = refs(
  CATALOGUE_SOURCE.outOfPossessionRoles,
)

/**
 * The counts the catalogue is expected to hold, asserted by
 * `test/catalogue.test.ts` so a re-scrape that silently drops rows is caught.
 */
export const CATALOGUE_COUNTS = {
  slotCodes: 24,
  basePositions: 14,
  positionGroups: 10,
  inPossessionRoles: 50,
  outOfPossessionRoles: 37,
  /** Distinct in-possession role *names* — fewer than the roles, deliberately. */
  distinctInPossessionRoleNames: 40,
} as const

// ---------------------------------------------------------------------------
// Nations (client ADR 0013)
// ---------------------------------------------------------------------------

/**
 * A nation code: ISO 3166-1 alpha-2, plus `XK` and FM's four home nations as
 * ISO 3166-2 (`GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR`) — and never `GB`, because
 * FM has no UK nation (server ADR 0008 §9, client ADR 0013).
 */
export type NationCode = string & { readonly __brand?: 'NationCode' }

/** One nation, as `nations.json` holds it. */
export interface Nation {
  readonly code: NationCode
  /** CLDR English, frozen into the file, a few hand-fixed. */
  readonly name: string
  /** FIFA's trigramme, or ISO alpha-3 where FIFA has none. **Display only.** */
  readonly short: string
  /** Search-only alternative names (`Ivory Coast`, `Holland`). Never matched on import. */
  readonly aliases: readonly string[]
}

/**
 * Every nation, sorted by English name. A frozen superset of FM's nations,
 * shared by FM26 and FM27. The server seeds `countries (code, name)` from
 * this same file.
 */
export const NATIONS: readonly Nation[] = nationsJson

const nationByCode = new Map<string, Nation>(NATIONS.map((nation) => [nation.code, nation]))

/** Is this a nation code the catalogue holds? */
export function isNationCode(value: string): value is NationCode {
  return nationByCode.has(value)
}

/** The nation with this code, or `undefined` if the code is unknown. */
export function nationOf(code: string): Nation | undefined {
  return nationByCode.get(code)
}

/** How many nations the catalogue holds, so a regeneration that drops rows is caught. */
export const NATION_COUNT = 253

// ---------------------------------------------------------------------------
// Playing-time categories
// ---------------------------------------------------------------------------

/**
 * Which players a playing-time category fits. FM offers a goalkeeper and an
 * outfield player different lists; the categories both lists share are `any`.
 */
export type PlayingTimeFit = 'goalkeeper' | 'outfield' | 'any'

/**
 * FM26's agreed-playing-time categories — the union of the goalkeeper's and the
 * outfield player's lists, **in FM's order**, with the goalkeeper block before
 * the outfield block (FM never shows the two side by side, so that interleave
 * is the author's call). Captured from the player screen's *Performance →
 * Playing Time Status* panel on 2026-11-13.
 *
 * FM also gates the three prospect categories by age. **The planner does
 * not**: fit is by position alone, and a prospect category is offered at any
 * age.
 *
 * Like the nations, this is external vocabulary with a reference table on the
 * server, and **the server seeds `playing_time_categories (code, label,
 * sort_order)` from this array** — `sort_order` is the index — so there is no
 * hand copy to drift.
 */
export const PLAYING_TIME_CATALOGUE = [
  { code: 'star_player', label: 'Star Player', fit: 'any' },
  { code: 'important_player', label: 'Important Player', fit: 'any' },
  { code: 'first_choice_goalkeeper', label: 'First-Choice Goalkeeper', fit: 'goalkeeper' },
  { code: 'cup_goalkeeper', label: 'Cup Goalkeeper', fit: 'goalkeeper' },
  { code: 'backup', label: 'Backup', fit: 'goalkeeper' },
  { code: 'regular_starter', label: 'Regular Starter', fit: 'outfield' },
  { code: 'squad_player', label: 'Squad Player', fit: 'outfield' },
  { code: 'impact_sub', label: 'Impact Sub', fit: 'outfield' },
  { code: 'fringe_player', label: 'Fringe Player', fit: 'outfield' },
  { code: 'breakthrough_prospect', label: 'Breakthrough Prospect', fit: 'any' },
  { code: 'future_prospect', label: 'Future Prospect', fit: 'any' },
  { code: 'youngster', label: 'Youngster', fit: 'any' },
  { code: 'emergency_backup', label: 'Emergency Backup', fit: 'any' },
  { code: 'surplus_to_requirements', label: 'Surplus to Requirements', fit: 'any' },
] as const satisfies ReadonlyArray<{
  readonly code: string
  readonly label: string
  readonly fit: PlayingTimeFit
}>

type PlayingTimeEntry = (typeof PLAYING_TIME_CATALOGUE)[number]

/** `players.playing_time` — the 14 codes, in FM's order. */
export const PLAYING_TIME_CATEGORIES = PLAYING_TIME_CATALOGUE.map(
  (entry) => entry.code,
) as unknown as readonly [PlayingTimeEntry['code'], ...PlayingTimeEntry['code'][]]
export type PlayingTimeCategory = PlayingTimeEntry['code']
export const playingTimeCategorySchema = z.enum(PLAYING_TIME_CATEGORIES)

const playingTimeByCode = new Map<string, PlayingTimeEntry>(
  PLAYING_TIME_CATALOGUE.map((entry) => [entry.code, entry]),
)

/** FM's label for a category (`star_player` → `Star Player`), or `undefined` if unknown. */
export function playingTimeLabelOf(code: string): string | undefined {
  return playingTimeByCode.get(code)?.label
}

/** Which players a category fits, or `undefined` if the code is unknown. */
export function playingTimeFitOf(code: string): PlayingTimeFit | undefined {
  return playingTimeByCode.get(code)?.fit
}

/**
 * A player is a **goalkeeper**, for playing time, when their best position is
 * `GK`. Everyone else — including a player with no best position — gets the
 * outfield list.
 */
export function isGoalkeeperForPlayingTime(bestPosition: string | null | undefined): boolean {
  return bestPosition === 'GK'
}

/**
 * The categories a player with this best position may hold, in FM's order: the
 * goalkeeper's 10 or the outfield player's 11. What the create form offers.
 */
export function playingTimeCategoriesFor(
  bestPosition: string | null | undefined,
): readonly PlayingTimeCategory[] {
  const excluded: PlayingTimeFit = isGoalkeeperForPlayingTime(bestPosition)
    ? 'outfield'
    : 'goalkeeper'
  return PLAYING_TIME_CATALOGUE.filter((entry) => entry.fit !== excluded).map((entry) => entry.code)
}

/** Does this category fit a player with this best position? `false` for an unknown code. */
export function playingTimeFits(code: string, bestPosition: string | null | undefined): boolean {
  const fit = playingTimeFitOf(code)
  if (fit === undefined) return false
  if (fit === 'any') return true
  return (fit === 'goalkeeper') === isGoalkeeperForPlayingTime(bestPosition)
}
