// The create form's draft (ADR 0006): the fields as entered, held by the caller
// so Esc can keep it (§5), and turned into a player only at save. Validation is
// the shared package's `validateRecord('player', …)`; the one rule the client
// adds, an empty position set, is built with the package's `rejection()`, so
// one error shape serves the form (§6).
import {
  AVAILABILITIES,
  CONTRACT_TYPES,
  HIERARCHIES,
  HOMEGROWN_STATUSES,
  OWNERSHIPS,
  rejection,
  validateRecord,
  type Availability,
  type ContractType,
  type CurrentAbilityScale,
  type Hierarchy,
  type HomegrownStatus,
  type Ownership,
  type Rejection,
  type RejectionContext,
  type WagePeriod,
} from '@thoross/fm-squad-planner-shared'
import {
  BASE_POSITIONS,
  POSITION_GROUPS,
  baseOf,
  inPossessionRolesOf,
  positionGroupOf,
  playingTimeCategoriesFor,
  playingTimeLabelOf,
  type BasePosition,
  type NationCode,
  type PlayingTimeCategory,
  type PositionGroup,
  type SlotCode,
} from '@thoross/fm-squad-planner-shared/catalogue'
import type { SelectOption } from '@thoross/fm-squad-planner-design-system'
import { roleKey, roleNameOf } from '#lib/depth-chart/operations.ts'
import type { FieldKey } from './draft-fields.ts'
import type { PlayerWithPositions } from './squad.ts'

export { fieldOf, firstInvalid, invalidFields, type FieldKey } from './draft-fields.ts'

/**
 * Where the form is opened from (ADR 0006 §1): adding a player, signing a
 * target, or editing a stored player, whose prefill is that player.
 */
export type Entry = 'add' | 'sign' | 'edit'

/**
 * *Counts as foreign* as stored: a select, since a checkbox can't say unknown
 * (ADR 0021 §5). The keys are what the select hands back.
 */
export const COUNTS_AS_FOREIGN_STORED = { yes: true, no: false, unknown: null } as const

export type CountsAsForeign = keyof typeof COUNTS_AS_FOREIGN_STORED

export interface PlayerDraft {
  name: string
  /** From a number input: `null` while blank. The package checks the range. */
  age: number | null
  nationality: NationCode | null
  currentAbility: number | null
  scale: CurrentAbilityScale
  potentialFloor: number | null
  potentialCeiling: number | null
  positions: SlotCode[]
  /** One of the base positions `positions` covers (ADR 0015 §5), or none. */
  bestPosition: BasePosition | null
  /** The ISO date the date picker gives, or `null` while none is picked. */
  contractExpiry: string | null
  /** A wage from a number input, `null` while blank. */
  wage: number | null
  /**
   * The period the wage is in: whatever FM reported for a stored wage, which
   * the form keeps, and otherwise the prefill's, the active season's.
   */
  wagePeriod: WagePeriod
  /** A transfer value range; one end alone is taken as both. */
  transferValueLow: number | null
  transferValueHigh: number | null
  contractType: ContractType
  playingTime: PlayingTimeCategory | null
  ownership: Ownership
  homegrown: HomegrownStatus
  countsAsForeign: CountsAsForeign
  /** FM's suggested role, abbreviated (`SK`, `BPD`): free text, blank for none. */
  bestRole: string
  hierarchy: Hierarchy
  availability: Availability
  availabilityNote: string
  notes: string
}

/**
 * What the caller opens the form with: a typed name, or the player being
 * edited. The depth chart's Create also passes the slot's position, which
 * opens as its base (ADR 0007 §1), and Sign a player passes the target's
 * position and role (ADR 0023 §6). A new player's contract opens to the
 * active season's end, which the caller passes.
 */
export interface Prefill {
  readonly name?: string
  readonly positions?: readonly SlotCode[]
  readonly bestRole?: string
  readonly contractExpiry?: string | null
  /** The wage period for a wage not yet entered: the active season's (ADR 0006, FE 02 amendment). */
  readonly wagePeriod?: WagePeriod
  readonly player?: PlayerWithPositions
}

export function newDraft(prefill: Prefill): PlayerDraft {
  if (prefill.player) {
    return draftOf(prefill.player, prefill.wagePeriod)
  }
  const bases = basesOf(prefill.positions ?? [])
  return {
    name: prefill.name ?? '',
    age: null,
    nationality: null,
    currentAbility: null,
    scale: 'first_team',
    potentialFloor: null,
    potentialCeiling: null,
    positions: bases,
    bestPosition: soleBase(bases),
    contractExpiry: prefill.contractExpiry ?? null,
    wage: null,
    wagePeriod: prefill.wagePeriod ?? 'per_week',
    transferValueLow: null,
    transferValueHigh: null,
    contractType: 'full_time',
    playingTime: null,
    ownership: 'owned',
    homegrown: 'none',
    countsAsForeign: 'unknown',
    bestRole: prefill.bestRole ?? '',
    hierarchy: 'other',
    availability: 'available',
    availabilityNote: '',
    notes: '',
  }
}

/** The stored *counts as foreign*, as the select's key. */
function countsAsForeignKey(stored: boolean | null): CountsAsForeign {
  return stored === null ? 'unknown' : stored ? 'yes' : 'no'
}

/**
 * A stored player as the form edits it. A fixed potential opens with no
 * ceiling, as the sliders hold one. Side slots open as their bases: the form's
 * grid shows only the 14 (ADR 0015 §1, amended), so an imported `DCR` would
 * otherwise have no cell and could be neither seen nor removed. The bases read
 * the same in FM's notation, and saving stores them. A side-slot best
 * position from before ADR 0015 §5 folds the same way.
 */
function draftOf({ player, positions }: PlayerWithPositions, wagePeriod?: WagePeriod): PlayerDraft {
  const best = player.best_position === null ? undefined : baseOf(player.best_position)
  const bases = basesOf(positions)
  return {
    name: player.name,
    age: player.age,
    nationality: player.nationality as NationCode | null,
    currentAbility: player.current_ability_stars,
    scale: player.current_ability_scale,
    potentialFloor: player.potential_floor,
    potentialCeiling:
      player.potential_ceiling === player.potential_floor ? null : player.potential_ceiling,
    positions: bases,
    bestPosition: best ?? soleBase(bases),
    contractExpiry: player.contract_expiry,
    wage: player.wage_amount,
    wagePeriod: player.wage_period ?? wagePeriod ?? 'per_week',
    transferValueLow: player.transfer_value_low,
    transferValueHigh: player.transfer_value_high,
    contractType: player.contract_type,
    playingTime: player.playing_time as PlayingTimeCategory | null,
    ownership: player.ownership,
    homegrown: player.homegrown_status,
    countsAsForeign: countsAsForeignKey(player.counts_as_foreign),
    bestRole: player.best_role ?? '',
    hierarchy: player.hierarchy,
    availability: player.availability,
    availabilityNote: player.availability_note ?? '',
    notes: player.notes ?? '',
  }
}

/** Whether the draft differs from what the form opened with (ADR 0006 §5). */
export function isDirty(draft: PlayerDraft, prefill: Prefill): boolean {
  return JSON.stringify(draft) !== JSON.stringify(newDraft(prefill))
}

/** A select's options over a vocabulary, in the vocabulary's order. */
function optionsOf<K extends string>(
  keys: readonly K[],
  labels: Record<K, string>,
): readonly SelectOption[] {
  return keys.map((key) => ({ key, label: labels[key] }))
}

export const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  youth: 'Youth',
  amateur: 'Amateur',
  part_time: 'Part-time',
  full_time: 'Full-time',
}

export const OWNERSHIP_LABELS: Record<Ownership, string> = {
  owned: 'Owned',
  on_loan: 'On loan',
  loaned_out: 'Loaned out',
}

export const HOMEGROWN_LABELS: Record<HomegrownStatus, string> = {
  trained_at_club: 'Trained at club',
  trained_in_country: 'Trained in country',
  none: 'Not homegrown',
}

const COUNTS_AS_FOREIGN_LABELS: Record<CountsAsForeign, string> = {
  yes: 'Yes',
  no: 'No',
  unknown: 'Unknown',
}

const COUNTS_AS_FOREIGN_KEYS = Object.keys(COUNTS_AS_FOREIGN_STORED) as CountsAsForeign[]

/** *Yes / No / Unknown*, here and wherever an unknown is answered in place (ADR 0024 §4). */
export const COUNTS_AS_FOREIGN_OPTIONS = optionsOf(COUNTS_AS_FOREIGN_KEYS, COUNTS_AS_FOREIGN_LABELS)

export const CONTRACT_TYPE_OPTIONS = optionsOf(CONTRACT_TYPES, CONTRACT_TYPE_LABELS)

/**
 * The playing-time categories FM offers a player with this best position: a
 * goalkeeper's list for `GK`, the outfield list otherwise, and for a player
 * with none, who counts as outfield.
 */
export function playingTimeOptions(bestPosition: BasePosition | null): readonly SelectOption[] {
  return playingTimeCategoriesFor(bestPosition).map((code) => ({
    key: code,
    label: playingTimeLabelOf(code)!,
  }))
}

/**
 * The best-position select's options: the base positions the set covers, once
 * each, in pitch order (ADR 0015 §5).
 */
export function bestPositionOptions(positions: readonly SlotCode[]): readonly SelectOption[] {
  return basesOf(positions).map((base) => ({ key: base, label: base }))
}

/** The base positions a set covers, once each, in pitch order. */
function basesOf(positions: readonly SlotCode[]): BasePosition[] {
  const covered = new Set(positions.map((code) => baseOf(code)))
  return BASE_POSITIONS.filter((base) => covered.has(base))
}

/** The base when there is only one to pick, as the form then hides the select. */
function soleBase(bases: readonly BasePosition[]): BasePosition | null {
  return bases.length === 1 ? bases[0]! : null
}

/**
 * Set the best position from the key its select handed back, kept to the
 * bases the set covers. A playing time the new position can't have is
 * dropped, as the package would refuse it.
 */
export function setBestPosition(draft: PlayerDraft, key: string | null): void {
  draft.bestPosition = keyIn(basesOf(draft.positions), key)
  draft.playingTime = keyIn(playingTimeCategoriesFor(draft.bestPosition), draft.playingTime)
}

/** The position groups a set covers, once each, in catalogue order. */
function groupsOf(positions: readonly SlotCode[]): PositionGroup[] {
  const covered = new Set(positions.map((code) => positionGroupOf(code)))
  return POSITION_GROUPS.filter((group) => covered.has(group))
}

/** Role names match without case, as the depth chart's prefill matches them. */
const sameRole = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * The best-role select's options: the in-possession roles of every group the
 * positions cover, keyed `<group>::<name>` as the depth chart's are, since a
 * name can sit under two groups. A saved role that is none of them stays as
 * an option of its own, keyed by itself, so opening a player never wipes it.
 */
export function bestRoleOptions(
  positions: readonly SlotCode[],
  saved: string,
): readonly SelectOption[] {
  const options: SelectOption[] = groupsOf(positions).flatMap((group) =>
    inPossessionRolesOf(group).map((name) => ({
      key: roleKey(group, name),
      label: name,
      detail: group,
    })),
  )
  const key = bestRoleKey(positions, saved)
  if (key !== null && !options.some((option) => option.key === key)) {
    options.push({ key, label: roleNameOf(key) })
  }
  return options
}

/**
 * The option a saved best role picks. A `<group>::<name>` key keeps its group
 * while the positions cover it; a bare name, such as a transfer target's
 * role, or a key whose group is gone, takes the first covered group with a
 * role of that name. Anything else, such as an imported FM abbreviation, is
 * its own key.
 */
export function bestRoleKey(positions: readonly SlotCode[], saved: string): string | null {
  const text = saved.trim()
  if (text === '') {
    return null
  }
  const groups = groupsOf(positions)
  const name = roleNameOf(text)
  const own = groups.find((group) => roleKey(group, name) === text)
  for (const group of own === undefined ? groups : [own]) {
    const role = inPossessionRolesOf(group).find((r) => sameRole(r, name))
    if (role !== undefined) {
      return roleKey(group, role)
    }
  }
  return text
}

/** Set the best role from its select's key, which the player stores. */
export function setBestRole(draft: PlayerDraft, key: string | null): void {
  draft.bestRole = key ?? ''
}

/**
 * Set the position set, clearing a best position it no longer covers, and
 * taking the base when it covers only one.
 */
export function setPositions(draft: PlayerDraft, positions: SlotCode[]): void {
  draft.positions = positions
  setBestPosition(draft, soleBase(basesOf(positions)) ?? draft.bestPosition)
}

const AVAILABILITY_LABELS: Record<Availability, string> = {
  available: 'Available',
  injured: 'Injured',
  long_term_absent: 'Long-term absent',
}

/** *Per week* / *Per annum*, wherever a wage's period is named. */
export const WAGE_PERIOD_LABELS: Record<WagePeriod, string> = {
  per_week: 'Per week',
  per_annum: 'Per annum',
}

export const WAGE_PERIOD_SHORT_LABELS: Record<WagePeriod, string> = {
  per_annum: 'p/a',
  per_week: 'p/w',
}

export const HIERARCHY_LABELS: Record<Hierarchy, string> = {
  team_leader: 'Team leader',
  highly_influential: 'Highly influential',
  influential: 'Influential',
  other: 'Other',
}

/** The vocabulary value a select handed back, typed. */
export function keyIn<K extends string>(keys: readonly K[], key: string | null): K | null {
  return keys.find((k) => k === key) ?? null
}

/** The fields the vocabulary selects edit. */
type ChoiceKey =
  | 'contractType'
  | 'playingTime'
  | 'ownership'
  | 'homegrown'
  | 'countsAsForeign'
  | 'hierarchy'
  | 'availability'

/** One of the vocabulary selects. */
export interface Choice {
  readonly field: FieldKey
  readonly key: ChoiceKey
  readonly label: string
  /** The options, which for playing time follow the best position. */
  readonly options: (draft: PlayerDraft) => readonly SelectOption[]
  /** Required selects have no × and always hold one of their keys. */
  readonly required: boolean
}

const fixed = (options: readonly SelectOption[]) => (): readonly SelectOption[] => options

/** The vocabulary selects of the positions and registration groups. */
export const CHOICES: readonly Choice[] = [
  {
    field: 'contract_type',
    key: 'contractType',
    label: 'Contract type',
    options: fixed(CONTRACT_TYPE_OPTIONS),
    required: true,
  },
  {
    field: 'playing_time',
    key: 'playingTime',
    label: 'Playing time',
    options: (draft) => playingTimeOptions(draft.bestPosition),
    required: false,
  },
  {
    field: 'ownership',
    key: 'ownership',
    label: 'Ownership',
    options: fixed(optionsOf(OWNERSHIPS, OWNERSHIP_LABELS)),
    required: true,
  },
  {
    field: 'homegrown_status',
    key: 'homegrown',
    label: 'Homegrown status',
    options: fixed(optionsOf(HOMEGROWN_STATUSES, HOMEGROWN_LABELS)),
    required: true,
  },
  {
    field: 'counts_as_foreign',
    key: 'countsAsForeign',
    label: 'Counts as foreign',
    options: fixed(COUNTS_AS_FOREIGN_OPTIONS),
    required: true,
  },
]

/** The status group's selects. */
export const HIERARCHY_CHOICE: Choice = {
  field: 'hierarchy',
  key: 'hierarchy',
  label: 'Hierarchy',
  options: fixed(optionsOf(HIERARCHIES, HIERARCHY_LABELS)),
  required: true,
}

export const AVAILABILITY_CHOICE: Choice = {
  field: 'availability',
  key: 'availability',
  label: 'Availability',
  options: fixed(optionsOf(AVAILABILITIES, AVAILABILITY_LABELS)),
  required: true,
}

/** Set a choice from the key its select handed back, kept to the vocabulary. */
export function choose(draft: PlayerDraft, choice: Choice, key: string | null): void {
  const keys = choice.options(draft).map((option) => option.key)
  ;(draft as unknown as Record<ChoiceKey, string | null>)[choice.key] = keyIn(keys, key)
}

/**
 * Who the player is, beside what the draft holds: a fresh id for a new one,
 * and the stored id, club and creation stamp for an edit, since an update
 * replaces the whole row.
 */
export interface PlayerBase {
  readonly id: string
  readonly club_id: string
  readonly created_at?: string | undefined
}

/** Trimmed text, or `null` when nothing is left. */
function textOrNull(text: string): string | null {
  return text.trim() || null
}

export type Built =
  | ({ readonly ok: true } & PlayerWithPositions)
  | { readonly ok: false; readonly rejections: readonly Rejection[] }

/**
 * The draft as a player for this club, or every reason it can't be one: the
 * package's verdict, then an empty position set (ADR 0015 §3), built with the
 * package's `rejection()` so it has the same shape.
 */
export function buildPlayer(draft: PlayerDraft, base: PlayerBase): Built {
  const name = draft.name.trim()
  const context: RejectionContext = { entity: 'player', id: base.id, label: name || null }
  const transferLow = draft.transferValueLow ?? draft.transferValueHigh
  const transferHigh = draft.transferValueHigh ?? draft.transferValueLow
  const checked = validateRecord('player', {
    id: base.id,
    club_id: base.club_id,
    ...(base.created_at === undefined ? {} : { created_at: base.created_at }),
    name,
    age: draft.age,
    nationality: draft.nationality,
    best_position: draft.bestPosition,
    best_role: bestRoleKey(draft.positions, draft.bestRole),
    current_ability_stars: draft.currentAbility,
    current_ability_scale: draft.scale,
    potential_floor: draft.potentialFloor,
    potential_ceiling: draft.potentialCeiling ?? draft.potentialFloor,
    contract_expiry: draft.contractExpiry,
    wage_amount: draft.wage,
    wage_period: draft.wage === null ? null : draft.wagePeriod,
    transfer_value_low: transferLow,
    transfer_value_high: transferHigh,
    contract_type: draft.contractType,
    playing_time: draft.playingTime,
    ownership: draft.ownership,
    homegrown_status: draft.homegrown,
    counts_as_foreign: COUNTS_AS_FOREIGN_STORED[draft.countsAsForeign],
    hierarchy: draft.hierarchy,
    availability: draft.availability,
    availability_note: textOrNull(draft.availabilityNote),
    notes: textOrNull(draft.notes),
  })
  const rejections = [...checked.rejections]
  if (draft.positions.length === 0) {
    rejections.push(
      rejection(context, 'shape', 'A player needs at least one position', ['positions']),
    )
  }
  if (!checked.ok || rejections.length > 0) {
    return { ok: false, rejections }
  }
  return { ok: true, player: checked.value, positions: [...draft.positions] }
}
