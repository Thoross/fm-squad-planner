// The import's proposal (ADR 0014 §§2–4, 9): a pure function of the parsed
// file, the user's decisions and the active club. The review holds only the
// file and one `RowDecision` per row, and derives this, so a reload recomputes
// it and the decisions survive. Nothing here touches Svelte or storage.
//
// Matching is server ADR 0008 §6: the normalised name, with nationality and
// then age only breaking ties, and never anything fuzzy. Ratings are never
// matched on, and current ability is compared only through `ratings/`.
import type { Rejection, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { playingTimeLabelOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import {
  OPTIONAL_FIELDS,
  normaliseName,
  validateCanonicalRow,
  type CanonicalField,
  type CanonicalRow,
  type OptionalField,
} from '@thoross/fm-squad-planner-shared/import-format'
import {
  CONTRACT_TYPE_LABELS,
  HIERARCHY_LABELS,
  HOMEGROWN_LABELS,
  OWNERSHIP_LABELS,
  WAGE_PERIOD_LABELS,
} from '#lib/players/draft.ts'
import { squadOf, type PlayerWithPositions } from '#lib/players/squad.ts'
import { formatPositions } from '#lib/positions/notation.ts'
import {
  compareCurrentAbility,
  sameCurrentAbility,
  type RatedCurrentAbility,
} from '#lib/ratings/compare.ts'
import {
  currentAbilityText,
  potentialAbilityText,
} from '@thoross/fm-squad-planner-design-system/values'
import type { FileRow } from './decode.ts'
import { nearMatch } from './near-match.ts'

/** The active club, as the import needs it: its players with their positions. */
export interface ClubSlice {
  readonly clubId: string
  readonly players: readonly PlayerWithPositions[]
}

export function clubSlice(save: SaveBundle, clubId: string): ClubSlice {
  return { clubId, players: squadOf(save, clubId) }
}

/**
 * Overrides on what the file says: the row the import uses is the validation
 * of `{...raw, ...edits}`, where `raw` is the file's object before validation.
 */
export type RowEdits = Partial<Record<CanonicalField, unknown>>

/** The user's one decision about a row (ADR 0014 §3). */
export interface RowDecision {
  /** The tick: the one way to leave a row out. */
  readonly included: boolean
  /** `auto` matches by name (server ADR 0008 §6). */
  readonly target: 'auto' | 'new' | { readonly player_id: string }
  readonly edits: RowEdits
}

/** A row nobody has touched. */
export const UNDECIDED: RowDecision = { included: true, target: 'auto', edits: {} }

/** Decisions by row index; a row with none is `UNDECIDED`. */
export type Decisions = Readonly<Record<number, RowDecision>>

/**
 * What a diff can change. Current ability is one field, stars and scale
 * together, and potential is one field, both ends (ADR 0014 §9).
 */
export type DiffField = 'name' | 'positions' | 'current_ability' | 'potential' | OptionalField

export interface Potential {
  readonly floor: number
  readonly ceiling: number
}

/** One changed field, as the player has it and as the row would leave it. */
export interface FieldChange {
  readonly field: DiffField
  readonly from: unknown
  readonly to: unknown
  /** CA on the same scale, or either end of potential, goes down. */
  readonly lower: boolean
  /** `false` for a current ability whose scale flips: no difference to read. */
  readonly comparable: boolean
}

interface RowBase {
  readonly index: number
  /** The row's name, or a stand-in when the file gave none. */
  readonly name: string
  readonly raw: unknown
  readonly row: CanonicalRow | null
  readonly included: boolean
}

export type ProposedRow = RowBase &
  (
    | {
        readonly group: 'update'
        readonly player_id: string
        readonly diff: readonly FieldChange[]
        readonly via: 'match' | 'chosen'
      }
    | {
        readonly group: 'add'
        /** `match`: nobody in the squad has the name; `chosen`: the user said add. */
        readonly via: 'match' | 'chosen'
        /** A near-miss player (ADR 0014 §5), only ever a suggestion. */
        readonly possible_match: string | null
      }
    | {
        readonly group: 'ambiguous'
        readonly candidates: readonly string[]
        readonly reason: 'several' | 'collision' | 'target_gone'
      }
    | { readonly group: 'rejected'; readonly rejections: readonly Rejection[] }
  )

export interface Proposal {
  readonly rows: readonly ProposedRow[]
}

type Target =
  | { readonly kind: 'rejected'; readonly rejections: readonly Rejection[] }
  | { readonly kind: 'add'; readonly via: 'match' | 'chosen' }
  | { readonly kind: 'player'; readonly player_id: string; readonly via: 'match' | 'chosen' }
  | {
      readonly kind: 'ambiguous'
      readonly candidates: readonly string[]
      readonly reason: 'several' | 'target_gone'
    }

export function propose(
  rows: readonly FileRow[],
  slice: ClubSlice,
  decisions: Decisions,
): Proposal {
  const byKey = new Map<string, PlayerWithPositions[]>()
  for (const member of slice.players) {
    const key = normaliseName(member.player.name)
    byKey.set(key, [...(byKey.get(key) ?? []), member])
  }
  const players = new Map(slice.players.map((m) => [m.player.id, m]))

  const tentative = rows.map((fileRow) => {
    const decision = decisions[fileRow.index] ?? UNDECIDED
    const effective = effectiveRow(fileRow, decision.edits)
    return { fileRow, decision, effective, target: targetOf(effective, decision, byKey, players) }
  })

  // One player, at most one row (server ADR 0008 §6.5), counting rows that
  // will import: unticking one of two unblocks the other.
  const claims = new Map<string, number>()
  for (const { decision, target } of tentative) {
    if (decision.included && target.kind === 'player') {
      claims.set(target.player_id, (claims.get(target.player_id) ?? 0) + 1)
    }
  }

  // The hint's candidates: players no included row lands on (ADR 0014 §5).
  const free = slice.players
    .filter((m) => !claims.has(m.player.id))
    .map((m) => ({ id: m.player.id, name: m.player.name }))

  return {
    rows: tentative.map(({ fileRow, decision, effective, target }): ProposedRow => {
      const base: RowBase = {
        index: fileRow.index,
        name: nameOf(effective.row, fileRow),
        raw: fileRow.raw,
        row: effective.row,
        included: decision.included,
      }
      switch (target.kind) {
        case 'rejected':
          return { ...base, group: 'rejected', rejections: target.rejections }
        case 'add':
          return {
            ...base,
            group: 'add',
            via: target.via,
            possible_match: target.via === 'match' ? nearMatch(base.name, free) : null,
          }
        case 'ambiguous':
          return { ...base, group: 'ambiguous', ...target }
        case 'player':
          if (decision.included && claims.get(target.player_id)! > 1) {
            return {
              ...base,
              group: 'ambiguous',
              candidates: [target.player_id],
              reason: 'collision',
            }
          }
          return {
            ...base,
            group: 'update',
            player_id: target.player_id,
            via: target.via,
            diff: diffOf(effective.row!, players.get(target.player_id)!),
          }
      }
    }),
  }
}

type Effective =
  | { readonly row: CanonicalRow; readonly rejections: readonly [] }
  | { readonly row: null; readonly rejections: readonly Rejection[] }

/** The row as validated with the user's edits over it. Untouched rows reuse the file's validation. */
function effectiveRow(fileRow: FileRow, edits: RowEdits): Effective {
  if (Object.keys(edits).length === 0) {
    return fileRow.row === null
      ? { row: null, rejections: fileRow.rejections }
      : { row: fileRow.row, rejections: [] }
  }
  const raw = typeof fileRow.raw === 'object' && fileRow.raw !== null ? fileRow.raw : {}
  const result = validateCanonicalRow({ ...raw, ...edits }, fileRow.index)
  return result.ok
    ? { row: result.value, rejections: [] }
    : { row: null, rejections: result.rejections }
}

function nameOf(row: CanonicalRow | null, fileRow: FileRow): string {
  if (row !== null) {
    return row.name
  }
  const raw = fileRow.raw as { name?: unknown } | null
  return typeof raw?.name === 'string' && raw.name.trim() !== ''
    ? raw.name
    : `Row ${fileRow.index + 1}`
}

function targetOf(
  effective: Effective,
  decision: RowDecision,
  byKey: ReadonlyMap<string, readonly PlayerWithPositions[]>,
  players: ReadonlyMap<string, PlayerWithPositions>,
): Target {
  const row = effective.row
  if (row === null) {
    return { kind: 'rejected', rejections: effective.rejections }
  }
  const named = byKey.get(normaliseName(row.name)) ?? []
  const target = decision.target
  if (target === 'new') {
    return { kind: 'add', via: 'chosen' }
  }
  if (target !== 'auto') {
    return players.has(target.player_id)
      ? { kind: 'player', player_id: target.player_id, via: 'chosen' }
      : { kind: 'ambiguous', candidates: named.map(idOf), reason: 'target_gone' }
  }
  if (named.length === 0) {
    return { kind: 'add', via: 'match' }
  }
  const left = narrow(row, named)
  return left.length === 1
    ? { kind: 'player', player_id: idOf(left[0]!), via: 'match' }
    : { kind: 'ambiguous', candidates: left.map(idOf), reason: 'several' }
}

const idOf = (member: PlayerWithPositions) => member.player.id

/**
 * Several players share the name: keep those with the row's nationality, then
 * those of the row's age or a year younger (an Advance Season since the last
 * import). A tie-break that would leave nobody, or that the row can't apply,
 * is skipped.
 */
function narrow(
  row: CanonicalRow,
  named: readonly PlayerWithPositions[],
): readonly PlayerWithPositions[] {
  let left = named
  const keep = (test: (member: PlayerWithPositions) => boolean) => {
    const kept = left.filter(test)
    left = kept.length > 0 ? kept : left
  }
  if (row.nationality !== undefined) {
    keep((m) => m.player.nationality === row.nationality)
  }
  const age = row.age
  if (age !== undefined) {
    keep((m) => m.player.age === age || m.player.age === age - 1)
  }
  return left
}

/**
 * What the row changes on the player: only supplied values, and only those
 * that differ (server ADR 0008 §7). Positions compare as a set.
 */
function diffOf(row: CanonicalRow, member: PlayerWithPositions): FieldChange[] {
  const { player, positions } = member
  const changes: FieldChange[] = []
  const plain = (field: DiffField, from: unknown, to: unknown) =>
    changes.push({ field, from, to, lower: false, comparable: true })

  if (row.name !== player.name) {
    plain('name', player.name, row.name)
  }
  const stored = new Set(positions)
  if (
    row.positions.length !== stored.size ||
    row.positions.some((code) => !stored.has(code as SlotCode))
  ) {
    plain('positions', positions, row.positions)
  }
  const fromCa: RatedCurrentAbility = {
    current_ability_stars: player.current_ability_stars,
    current_ability_scale: player.current_ability_scale,
  }
  const toCa: RatedCurrentAbility = {
    current_ability_stars: row.current_ability_stars,
    current_ability_scale: row.current_ability_scale,
  }
  if (!sameCurrentAbility(toCa, fromCa)) {
    const ca = compareCurrentAbility(toCa, fromCa)
    changes.push({
      field: 'current_ability',
      from: fromCa,
      to: toCa,
      lower: ca.comparable && ca.difference < 0,
      comparable: ca.comparable,
    })
  }
  const fromPa: Potential = { floor: player.potential_floor, ceiling: player.potential_ceiling }
  const toPa: Potential = { floor: row.potential_floor, ceiling: row.potential_ceiling }
  if (fromPa.floor !== toPa.floor || fromPa.ceiling !== toPa.ceiling) {
    changes.push({
      field: 'potential',
      from: fromPa,
      to: toPa,
      lower: toPa.floor < fromPa.floor || toPa.ceiling < fromPa.ceiling,
      comparable: true,
    })
  }
  for (const field of OPTIONAL_FIELDS) {
    const to = row[field]
    if (to !== undefined && to !== player[field]) {
      plain(field, player[field], to)
    }
  }
  return changes
}

/** *Keep <old value>*: the stored value written back as an edit, so the field drops out of the diff. */
export function keepEdit(change: FieldChange): RowEdits {
  switch (change.field) {
    case 'current_ability': {
      const from = change.from as RatedCurrentAbility
      return {
        current_ability_stars: from.current_ability_stars,
        current_ability_scale: from.current_ability_scale,
      }
    }
    case 'potential': {
      const from = change.from as Potential
      return { potential_floor: from.floor, potential_ceiling: from.ceiling }
    }
    case 'positions':
      return { positions: [...(change.from as readonly string[])] }
    default:
      return { [change.field]: change.from }
  }
}

/** How the diff and the review name each field. */
export const FIELD_LABELS: Record<DiffField, string> = {
  name: 'Name',
  positions: 'Positions',
  current_ability: 'Current ability',
  potential: 'Potential',
  best_position: 'Best position',
  best_role: 'Best role',
  age: 'Age',
  nationality: 'Nation',
  playing_time: 'Playing time',
  contract_expiry: 'Contract expires',
  contract_type: 'Contract type',
  ownership: 'Ownership',
  homegrown_status: 'Homegrown status',
  counts_as_foreign: 'Counts as foreign',
  transfer_value_low: 'Transfer value (low)',
  transfer_value_high: 'Transfer value (high)',
  wage_amount: 'Wage',
  wage_period: 'Wage period',
  hierarchy: 'Hierarchy',
}

const VOCABULARY_LABELS: Partial<Record<DiffField, Record<string, string>>> = {
  contract_type: CONTRACT_TYPE_LABELS,
  ownership: OWNERSHIP_LABELS,
  homegrown_status: HOMEGROWN_LABELS,
  hierarchy: HIERARCHY_LABELS,
  wage_period: WAGE_PERIOD_LABELS,
}

/** A field's value as the diff writes it: the ratings' and positions' text forms, `—` for none. */
export function valueText(field: DiffField, value: unknown): string {
  if (value === null || value === undefined) {
    return '—'
  }
  switch (field) {
    case 'current_ability': {
      const ca = value as RatedCurrentAbility
      return currentAbilityText(ca.current_ability_stars, ca.current_ability_scale)
    }
    case 'potential': {
      const pa = value as Potential
      return potentialAbilityText(pa.floor, pa.ceiling)
    }
    case 'positions':
      return formatPositions(value as readonly SlotCode[])
    case 'playing_time':
      return playingTimeLabelOf(value as string) ?? String(value)
    case 'counts_as_foreign':
      return value === true ? 'Yes' : 'No'
  }
  return VOCABULARY_LABELS[field]?.[value as string] ?? String(value)
}

/** Where a row stands, as its list badge says (ADR 0016 §1). */
export interface Badge {
  readonly text: string
  /** Shown with a `!`, and visited by the `!` key. */
  readonly needsDecision: boolean
}

const AMBIGUOUS_TEXT = {
  collision: 'same player twice',
  target_gone: 'player deleted',
} as const

export function badgeOf(row: ProposedRow): Badge {
  if (!row.included) {
    return { text: 'not imported', needsDecision: false }
  }
  switch (row.group) {
    case 'update':
      return {
        text: row.diff.length === 0 ? 'unchanged' : `update · ${row.diff.length}`,
        needsDecision: false,
      }
    case 'add':
      return row.possible_match === null
        ? { text: 'add', needsDecision: false }
        : { text: 'add · could be same', needsDecision: true }
    case 'ambiguous':
      return {
        text:
          row.reason === 'several'
            ? `${row.candidates.length} in squad`
            : AMBIGUOUS_TEXT[row.reason],
        needsDecision: true,
      }
    case 'rejected':
      return { text: 'won’t import', needsDecision: true }
  }
}
