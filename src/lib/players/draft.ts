// The create form's draft (ADR 0006): the fields as entered, held by the caller
// so Esc can keep it (§5), and turned into a player only at save. Validation is
// the shared package's `validateRecord('player', …)`; the one rule the client
// adds, an empty position set, is built with the package's `rejection()`, so
// one error shape serves the form (§6).
import {
  CONTRACT_TYPES,
  HOMEGROWN_STATUSES,
  OWNERSHIPS,
  rejection,
  validateRecord,
  type ContractType,
  type CurrentAbilityScale,
  type HomegrownStatus,
  type Ownership,
  type Rejection,
  type RejectionContext,
} from '@thoross/fm-squad-planner-shared'
import {
  playingTimeCategoriesFor,
  playingTimeLabelOf,
  type NationCode,
  type PlayingTimeCategory,
  type SlotCode,
} from '@thoross/fm-squad-planner-shared/catalogue'
import type { SelectOption } from '#lib/design-system/select-filter.ts'
import type { PlayerWithPositions } from './squad.ts'

/** Where the form is opened from (ADR 0006 §1). Only `add` is wired so far. */
export type Entry = 'add' | 'sign'

/**
 * *Counts as foreign* as stored: a select, since a checkbox can't say unknown
 * (ADR 0021 §5). The keys are what the select hands back.
 */
const COUNTS_AS_FOREIGN_STORED = { yes: true, no: false, unknown: null } as const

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
  /** The ISO date the date picker gives, or `null` while none is picked. */
  contractExpiry: string | null
  /** A weekly wage from a number input, `null` while blank. */
  wage: number | null
  contractType: ContractType
  playingTime: PlayingTimeCategory | null
  ownership: Ownership
  homegrown: HomegrownStatus
  countsAsForeign: CountsAsForeign
}

/** What the caller opens the form with. */
export interface Prefill {
  readonly name?: string
}

export function newDraft(prefill: Prefill): PlayerDraft {
  return {
    name: prefill.name ?? '',
    age: null,
    nationality: null,
    currentAbility: null,
    scale: 'first_team',
    potentialFloor: null,
    potentialCeiling: null,
    positions: [],
    contractExpiry: null,
    wage: null,
    contractType: 'full_time',
    playingTime: null,
    ownership: 'owned',
    homegrown: 'none',
    countsAsForeign: 'unknown',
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

const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  youth: 'Youth',
  amateur: 'Amateur',
  part_time: 'Part-time',
  full_time: 'Full-time',
}

const OWNERSHIP_LABELS: Record<Ownership, string> = {
  owned: 'Owned',
  on_loan: 'On loan',
  loaned_out: 'Loaned out',
}

const HOMEGROWN_LABELS: Record<HomegrownStatus, string> = {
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

export const CONTRACT_TYPE_OPTIONS = optionsOf(CONTRACT_TYPES, CONTRACT_TYPE_LABELS)

/** The contract section's opening line: its current choices (ADR 0006 §2, amended). */
export function contractSummary(draft: PlayerDraft): string {
  return [
    CONTRACT_TYPE_LABELS[draft.contractType],
    OWNERSHIP_LABELS[draft.ownership],
    HOMEGROWN_LABELS[draft.homegrown],
  ].join(' · ')
}

/**
 * The playing-time categories the form offers. The form sets no best
 * position, which the best-position select chooses (ADR 0015 §5), and a
 * player with none counts as outfield, so these are the outfield list.
 */
export const PLAYING_TIME_OPTIONS: readonly SelectOption[] = playingTimeCategoriesFor(null).map(
  (code) => ({ key: code, label: playingTimeLabelOf(code)! }),
)

/** The vocabulary value a select handed back, typed. */
export function keyIn<K extends string>(keys: readonly K[], key: string | null): K | null {
  return keys.find((k) => k === key) ?? null
}

/** The form's accordion sections, in order (ADR 0006 §2, amended). */
export type Section = 'details' | 'ratings' | 'positions' | 'contract'

/** Every section but the contract block starts open. */
export const OPEN_ON_ENTRY: readonly Section[] = ['details', 'ratings', 'positions']

/** The form's fields in Tab order, each with the section it sits in. */
const FIELD_SECTIONS = [
  ['name', 'details'],
  ['age', 'details'],
  ['nationality', 'details'],
  ['current_ability', 'ratings'],
  ['potential', 'ratings'],
  ['positions', 'positions'],
  ['contract_expiry', 'contract'],
  ['wage', 'contract'],
  ['contract_type', 'contract'],
  ['playing_time', 'contract'],
  ['ownership', 'contract'],
  ['homegrown_status', 'contract'],
  ['counts_as_foreign', 'contract'],
] as const satisfies readonly (readonly [string, Section])[]

/** A field of the form; `form` is where a refusal that owns no field shows. */
export type FieldKey = (typeof FIELD_SECTIONS)[number][0] | 'form'

const FIELDS: readonly FieldKey[] = FIELD_SECTIONS.map(([field]) => field)

/** The section a field sits in, so a refused save can open it first. */
export function sectionOf(field: FieldKey): Section | null {
  return FIELD_SECTIONS.find(([key]) => key === field)?.[1] ?? null
}

/** The fields the vocabulary selects edit. */
type ChoiceKey = 'contractType' | 'playingTime' | 'ownership' | 'homegrown' | 'countsAsForeign'

/** One of the contract section's vocabulary selects. */
export interface Choice {
  readonly field: FieldKey
  readonly key: ChoiceKey
  readonly label: string
  readonly options: readonly SelectOption[]
  /** Required selects have no × and always hold one of their keys. */
  readonly required: boolean
}

/** The contract section's selects, in Tab order. */
export const CHOICES: readonly Choice[] = [
  {
    field: 'contract_type',
    key: 'contractType',
    label: 'Contract type',
    options: CONTRACT_TYPE_OPTIONS,
    required: true,
  },
  {
    field: 'playing_time',
    key: 'playingTime',
    label: 'Playing time',
    options: PLAYING_TIME_OPTIONS,
    required: false,
  },
  {
    field: 'ownership',
    key: 'ownership',
    label: 'Ownership',
    options: optionsOf(OWNERSHIPS, OWNERSHIP_LABELS),
    required: true,
  },
  {
    field: 'homegrown_status',
    key: 'homegrown',
    label: 'Homegrown status',
    options: optionsOf(HOMEGROWN_STATUSES, HOMEGROWN_LABELS),
    required: true,
  },
  {
    field: 'counts_as_foreign',
    key: 'countsAsForeign',
    label: 'Counts as foreign',
    options: optionsOf(COUNTS_AS_FOREIGN_KEYS, COUNTS_AS_FOREIGN_LABELS),
    required: true,
  },
]

/** Set a choice from the key its select handed back, kept to the vocabulary. */
export function choose(draft: PlayerDraft, choice: Choice, key: string | null): void {
  const keys = choice.options.map((option) => option.key)
  ;(draft as unknown as Record<ChoiceKey, string | null>)[choice.key] = keyIn(keys, key)
}

/** Which form field a stored column's refusal belongs to, where they differ. */
const FIELD_OF_COLUMN: Record<string, FieldKey> = {
  current_ability_stars: 'current_ability',
  current_ability_scale: 'current_ability',
  potential_floor: 'potential',
  potential_ceiling: 'potential',
  wage_amount: 'wage',
  wage_period: 'wage',
}

/** The field that owns a rejection's path, where it is shown. */
export function fieldOf(path: readonly (string | number)[]): FieldKey {
  const head = String(path[0])
  if (head in FIELD_OF_COLUMN) {
    return FIELD_OF_COLUMN[head]!
  }
  return (FIELDS as readonly string[]).includes(head) ? (head as FieldKey) : 'form'
}

/** Where focus goes after a refused save: the first invalid field in Tab order. */
export function firstInvalid(rejections: readonly Rejection[]): FieldKey | null {
  const owners = new Set(rejections.map((r) => fieldOf(r.path)))
  return FIELDS.find((field) => owners.has(field)) ?? (owners.size > 0 ? 'form' : null)
}

export type Built =
  | ({ readonly ok: true } & PlayerWithPositions)
  | { readonly ok: false; readonly rejections: readonly Rejection[] }

/**
 * The draft as a player for this club, or every reason it can't be one: the
 * package's verdict, then an empty position set (ADR 0015 §3), built with the
 * package's `rejection()` so it has the same shape.
 */
export function buildPlayer(draft: PlayerDraft, ids: { id: string; club_id: string }): Built {
  const name = draft.name.trim()
  const context: RejectionContext = { entity: 'player', id: ids.id, label: name || null }
  const checked = validateRecord('player', {
    ...ids,
    name,
    age: draft.age,
    nationality: draft.nationality,
    current_ability_stars: draft.currentAbility,
    current_ability_scale: draft.scale,
    potential_floor: draft.potentialFloor,
    potential_ceiling: draft.potentialCeiling ?? draft.potentialFloor,
    contract_expiry: draft.contractExpiry,
    wage_amount: draft.wage,
    wage_period: draft.wage === null ? null : 'per_week',
    contract_type: draft.contractType,
    playing_time: draft.playingTime,
    ownership: draft.ownership,
    homegrown_status: draft.homegrown,
    counts_as_foreign: COUNTS_AS_FOREIGN_STORED[draft.countsAsForeign],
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
