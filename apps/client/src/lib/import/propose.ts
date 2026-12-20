// The import's proposal (ADR 0014 §§2–4, 9): a pure function of the parsed
// file, the user's decisions and the active club. The review holds only the
// file and one `RowDecision` per row, and derives this, so a reload recomputes
// it and the decisions survive. Nothing here touches Svelte or storage.
//
// Matching is server ADR 0008 §6: the normalised name, with nationality and
// then age only breaking ties, and never anything fuzzy. Ratings are never
// matched on, and current ability is compared only through `ratings/`.
import type { Rejection, SaveBundle } from '@thoross/fm-squad-planner-shared'
import {
  normaliseName,
  validateCanonicalRow,
  type CanonicalField,
  type CanonicalRow,
  type OptionalField,
} from '@thoross/fm-squad-planner-shared/import-format'
import { squadOf, type PlayerWithPositions } from '#lib/players/squad.ts'
import type { FileRow } from './decode.ts'
import { nearMatch, type Candidate } from './near-match.ts'
import { diffOf } from './proposal-diff.ts'

export { keepEdit, stillKept, suppliedFields, undoKeep } from './proposal-diff.ts'
export {
  FIELD_LABELS,
  abilityRating,
  arrivesWith,
  badgeOf,
  valueText,
  type ArrivalLine,
  type Badge,
} from './proposal-display.ts'

/** The active club, as the import needs it: its players with their positions. */
export interface ClubSlice {
  readonly clubId: string
  readonly players: readonly PlayerWithPositions[]
  /** The save's display currency, for the amounts the review shows. */
  readonly currency: string
}

export function clubSlice(save: SaveBundle, clubId: string): ClubSlice {
  return { clubId, players: squadOf(save, clubId), currency: save.save.display_currency }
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
  | {
      readonly kind: 'player'
      readonly row: CanonicalRow
      readonly member: PlayerWithPositions
      readonly via: 'match' | 'chosen'
    }
  | {
      readonly kind: 'ambiguous'
      readonly candidates: readonly string[]
      readonly reason: 'several' | 'target_gone'
    }

interface PendingRow {
  readonly base: RowBase
  readonly target: Target
}

export function propose(
  rows: readonly FileRow[],
  slice: ClubSlice,
  decisions: Decisions,
): Proposal {
  const { byId, byName } = indexSquad(slice.players)
  const pending = rows.map((fileRow): PendingRow => {
    const decision = decisions[fileRow.index] ?? UNDECIDED
    const effective = effectiveRow(fileRow, decision.edits)
    return {
      base: {
        index: fileRow.index,
        name: nameOf(effective.row, fileRow),
        raw: fileRow.raw,
        row: effective.row,
        included: decision.included,
      },
      target: targetOf(effective, decision.target, byName, byId),
    }
  })
  const claims = playerClaims(pending)
  // A possible match must be a player no included row lands on (ADR 0014 §5).
  const unclaimed = slice.players
    .filter((member) => !claims.has(idOf(member)))
    .map(({ player: { id, name } }) => ({ id, name }))

  return { rows: pending.map((row) => proposedRow(row, claims, unclaimed)) }
}

function indexSquad(players: readonly PlayerWithPositions[]) {
  const byId = new Map<string, PlayerWithPositions>()
  const byName = new Map<string, PlayerWithPositions[]>()
  for (const member of players) {
    byId.set(idOf(member), member)
    const key = normaliseName(member.player.name)
    const named = byName.get(key) ?? []
    named.push(member)
    byName.set(key, named)
  }
  return { byId, byName }
}

/** Included rows alone count toward collisions (server ADR 0008 §6.5). */
function playerClaims(rows: readonly PendingRow[]): ReadonlyMap<string, number> {
  const claims = new Map<string, number>()
  for (const { base, target } of rows) {
    if (base.included && target.kind === 'player') {
      const id = idOf(target.member)
      claims.set(id, (claims.get(id) ?? 0) + 1)
    }
  }
  return claims
}

function proposedRow(
  { base, target }: PendingRow,
  claims: ReadonlyMap<string, number>,
  unclaimed: readonly Candidate[],
): ProposedRow {
  switch (target.kind) {
    case 'rejected':
      return { ...base, group: 'rejected', rejections: target.rejections }
    case 'add':
      return {
        ...base,
        group: 'add',
        via: target.via,
        possible_match: target.via === 'match' ? nearMatch(base.name, unclaimed) : null,
      }
    case 'ambiguous':
      return { ...base, group: 'ambiguous', ...target }
    case 'player': {
      const { member, row, via } = target
      const player_id = idOf(member)
      if (base.included && claims.get(player_id)! > 1) {
        return {
          ...base,
          group: 'ambiguous',
          candidates: [player_id],
          reason: 'collision',
        }
      }
      return {
        ...base,
        group: 'update',
        player_id,
        via,
        diff: diffOf(row, member),
      }
    }
  }
}

type Effective = Pick<FileRow, 'row' | 'rejections'>

/** The row as validated with the user's edits over it. Untouched rows reuse the file's validation. */
function effectiveRow(fileRow: FileRow, edits: RowEdits): Effective {
  if (Object.keys(edits).length === 0) {
    return fileRow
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
  target: RowDecision['target'],
  byName: ReadonlyMap<string, readonly PlayerWithPositions[]>,
  players: ReadonlyMap<string, PlayerWithPositions>,
): Target {
  const row = effective.row
  if (row === null) {
    return { kind: 'rejected', rejections: effective.rejections }
  }
  if (target === 'new') {
    return { kind: 'add', via: 'chosen' }
  }
  const named = byName.get(normaliseName(row.name)) ?? []
  if (target !== 'auto') {
    const member = players.get(target.player_id)
    return member === undefined
      ? { kind: 'ambiguous', candidates: named.map(idOf), reason: 'target_gone' }
      : { kind: 'player', row, member, via: 'chosen' }
  }
  if (named.length === 0) {
    return { kind: 'add', via: 'match' }
  }
  const left = narrow(row, named)
  return left.length === 1
    ? { kind: 'player', row, member: players.get(idOf(left[0]!))!, via: 'match' }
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
