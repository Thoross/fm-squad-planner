// How the review resolves a row (ADR 0016 §§2–3), as plain data the detail
// pane draws. An exception is answered in a comparison against the squad,
// since the list shows only the file and every exception is about the squad.
// Until it is answered there is no target select. A resolved row names its
// target, and Change offers the one select over every squad player.
import { nationOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { normaliseName, type CanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import type { SelectOption } from '@thoross/fm-squad-planner-design-system'
import {
  currentAbilityText,
  potentialAbilityText,
} from '@thoross/fm-squad-planner-design-system/values'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import { formatPositions } from '#lib/positions/notation.ts'
import { sameCurrentAbility, type RatedCurrentAbility } from '#lib/ratings/compare.ts'
import {
  type ClubSlice,
  type Decisions,
  type Proposal,
  type ProposedRow,
  type RowDecision,
} from './propose.ts'

/** One click's worth of decisions, possibly over several rows. */
export interface Answer {
  readonly label: string
  readonly decisions: readonly { readonly index: number; readonly change: Partial<RowDecision> }[]
}

export interface Cell {
  readonly text: string
  /** Equal to the line it is compared with, and shown bold. */
  readonly same: boolean
}

export interface ComparisonLine {
  readonly label: string
  /** Name, age, nation, positions, current ability, potential. */
  readonly cells: readonly Cell[]
  /** The deleted choice of a `target_gone` row. */
  readonly struck: boolean
  readonly answers: readonly Answer[]
}

export interface Comparison {
  readonly caption: string
  /** The table: what is compared with, first. Empty when there is nothing to compare. */
  readonly lines: readonly ComparisonLine[]
  /** Answers under the table, for the row as a whole. */
  readonly answers: readonly Answer[]
}

export const COLUMNS = ['Name', 'Age', 'Nation', 'Positions', 'CA', 'Potential'] as const

/** Who the review compares: a file row or a squad player, as six values. */
interface Values {
  readonly name: string
  readonly age: number | null | undefined
  readonly nationality: string | null | undefined
  readonly positions: readonly SlotCode[]
  readonly ca: RatedCurrentAbility
  readonly potential: string
}

function rowValues(row: CanonicalRow): Values {
  return {
    name: row.name,
    age: row.age,
    nationality: row.nationality,
    positions: row.positions as readonly SlotCode[],
    ca: {
      current_ability_stars: row.current_ability_stars,
      current_ability_scale: row.current_ability_scale,
    },
    potential: potentialAbilityText(row.potential_floor, row.potential_ceiling),
  }
}

function playerValues({ player, positions }: PlayerWithPositions): Values {
  return {
    name: player.name,
    age: player.age,
    nationality: player.nationality,
    positions,
    ca: {
      current_ability_stars: player.current_ability_stars,
      current_ability_scale: player.current_ability_scale,
    },
    potential: potentialAbilityText(player.potential_floor, player.potential_ceiling),
  }
}

const dash = (value: unknown) => (value === null || value === undefined ? '—' : String(value))
const nationText = (code: string | null | undefined) =>
  // A validated row or a stored player only ever holds a known code.
  code === null || code === undefined ? '—' : nationOf(code)!.name

/**
 * Each value as text, bold where it equals `against`'s. Names match as the
 * import matches them, and current ability only through `ratings/`.
 */
function cellsOf(values: Values, against: Values | null): Cell[] {
  const texts = (v: Values) => [
    v.name,
    dash(v.age),
    nationText(v.nationality),
    formatPositions(v.positions),
    currentAbilityText(v.ca.current_ability_stars, v.ca.current_ability_scale),
    v.potential,
  ]
  const mine = texts(values)
  if (against === null) {
    return mine.map((text) => ({ text, same: false }))
  }
  const theirs = texts(against)
  const same = (i: number) => {
    switch (i) {
      case 0:
        return normaliseName(values.name) === normaliseName(against.name)
      case 4:
        return sameCurrentAbility(values.ca, against.ca)
      default:
        return mine[i] === theirs[i]
    }
  }
  return mine.map((text, i) => ({ text, same: same(i) }))
}

const line = (
  label: string,
  values: Values,
  against: Values | null,
  answers: readonly Answer[] = [],
  struck = false,
): ComparisonLine => ({ label, cells: cellsOf(values, against), struck, answers })

const answer = (label: string, index: number, change: Partial<RowDecision>): Answer => ({
  label,
  decisions: [{ index, change }],
})

const ADD_THEM = 'No — a different player, add them'
const KEEP_DELETED = 'Keep them deleted — don’t import this row'

/**
 * The comparison `row` is resolved in, or `null` when it needs none: a
 * resolved row, a plain add, a rejected row or an unticked one. `gone` finds a
 * deleted player as the review last saw them, to strike through.
 */
export function comparisonOf(
  row: ProposedRow,
  proposal: Proposal,
  slice: ClubSlice,
  decisions: Decisions,
  gone: ReadonlyMap<string, PlayerWithPositions>,
): Comparison | null {
  if (!row.included || row.row === null) {
    return null
  }
  const players = new Map(slice.players.map((m) => [m.player.id, m]))
  const file = rowValues(row.row)
  const candidateLine = (m: PlayerWithPositions, k: number) =>
    line(`Squad player ${k + 1}`, playerValues(m), file, [
      answer('This one', row.index, { target: { player_id: m.player.id } }),
    ])

  if (row.group === 'add' && row.possible_match !== null) {
    const near = players.get(row.possible_match)!
    return {
      caption: 'This looks new, but the name is close to someone in your squad. Same player?',
      lines: [
        line('In the file', file, null),
        line('In your squad', playerValues(near), file, [
          answer('Same player — update them', row.index, {
            target: { player_id: near.player.id },
          }),
        ]),
      ],
      answers: [answer(ADD_THEM, row.index, { target: 'new' })],
    }
  }
  if (row.group !== 'ambiguous') {
    return null
  }
  switch (row.reason) {
    case 'several': {
      const candidates = row.candidates.map((id) => players.get(id)!)
      return {
        caption: `One row in your file, ${candidates.length} players in your squad. Which one is it?`,
        lines: [line('In the file', file, null), ...candidates.map(candidateLine)],
        answers: [],
      }
    }
    case 'collision': {
      const player = players.get(row.candidates[0]!)!
      const squad = playerValues(player)
      const rivals = proposal.rows.filter(
        (r) =>
          r.included &&
          r.group === 'ambiguous' &&
          r.reason === 'collision' &&
          r.candidates[0] === player.player.id,
      )
      return {
        caption: `${rivals.length} rows in your file, 1 player in your squad. Which row is them?`,
        lines: [
          line('In your squad', squad, null),
          ...rivals.map((r) =>
            line(
              `File row ${r.index + 1}${r.index === row.index ? ' (this one)' : ''}`,
              rowValues(r.row!),
              squad,
              [
                {
                  label: 'Use this row',
                  decisions: rivals
                    .filter((other) => other.index !== r.index)
                    .map((other) => ({ index: other.index, change: { included: false } })),
                },
                answer('Add as new', r.index, { target: 'new' }),
              ],
            ),
          ),
        ],
        answers: [],
      }
    }
    case 'target_gone': {
      const keep = answer(KEEP_DELETED, row.index, { included: false })
      const candidates = row.candidates.map((id) => players.get(id)!)
      if (candidates.length === 0) {
        return {
          caption:
            'The player you chose has been deleted, and nobody else in your squad has this name.',
          lines: [],
          answers: [answer('Add them as a new player', row.index, { target: 'new' }), keep],
        }
      }
      // Only a chosen player can be gone.
      const target = decisions[row.index]!.target as { readonly player_id: string }
      const chosen = gone.get(target.player_id)
      return {
        caption: `The player you chose has been deleted. Is it ${candidates.length === 1 ? 'this one' : 'one of these'} instead?`,
        lines: [
          line('In the file', file, null),
          ...(chosen === undefined
            ? []
            : [line('You chose (deleted)', playerValues(chosen), file, [], true)]),
          ...candidates.map(candidateLine),
        ],
        answers: [answer(ADD_THEM, row.index, { target: 'new' }), keep],
      }
    }
  }
}

/** What *Imports as* says about a row (ADR 0016 §3). */
export type ImportsAs =
  | { readonly kind: 'resolved'; readonly name: string; readonly how: string }
  /** An exception: answered only in the comparison. */
  | { readonly kind: 'undecided' }
  /** Rejected or unticked: it imports as nothing. */
  | { readonly kind: 'none' }

export function importsAsOf(row: ProposedRow, slice: ClubSlice): ImportsAs {
  if (!row.included) {
    return { kind: 'none' }
  }
  switch (row.group) {
    case 'rejected':
      return { kind: 'none' }
    case 'ambiguous':
      return { kind: 'undecided' }
    case 'add':
      if (row.possible_match !== null) {
        return { kind: 'undecided' }
      }
      return {
        kind: 'resolved',
        name: 'New player',
        how: row.via === 'chosen' ? 'your choice' : 'no match in your squad',
      }
    case 'update': {
      const player = slice.players.find((m) => m.player.id === row.player_id)!.player
      return {
        kind: 'resolved',
        name: player.name,
        how: row.via === 'chosen' ? 'your choice' : 'matched by name',
      }
    }
  }
}

/** A decision's target as the select's key: `auto`, `new`, or a player id. */
export function targetKey(target: RowDecision['target']): string {
  return typeof target === 'object' ? target.player_id : target
}

export function targetOf(key: string): RowDecision['target'] {
  return key === 'auto' || key === 'new' ? key : { player_id: key }
}

/**
 * The one select's options for changing `row`'s target: Match by name, every
 * squad player with those sharing the row's name first, each noting a row
 * that already updates them, then Add as a new player. Leaving a row out is
 * the tick's alone, so it is never an option.
 */
export function targetOptions(
  row: ProposedRow,
  proposal: Proposal,
  slice: ClubSlice,
): SelectOption[] {
  const key = normaliseName(row.name)
  const shares = (m: PlayerWithPositions) => normaliseName(m.player.name) === key
  const sharing = slice.players.filter(shares)
  const updatedBy = new Map<string, number>()
  for (const r of proposal.rows) {
    if (r.index === row.index || !r.included) {
      continue
    }
    // A colliding row lands on its player too, which is when the note matters most.
    const target =
      r.group === 'update'
        ? r.player_id
        : r.group === 'ambiguous' && r.reason === 'collision'
          ? r.candidates[0]!
          : null
    if (target !== null && !updatedBy.has(target)) {
      updatedBy.set(target, r.index)
    }
  }
  const auto =
    sharing.length === 0
      ? 'nobody in your squad has this name: adds'
      : sharing.length === 1
        ? sharing[0]!.player.name
        : `${sharing.length} players share this name`
  const players = [...sharing, ...slice.players.filter((m) => !shares(m))].map(
    ({ player, positions }): SelectOption => {
      const by = updatedBy.get(player.id)
      return {
        key: player.id,
        label: player.name,
        detail: [
          ...(shares({ player, positions }) ? ['shares the name'] : []),
          dash(player.age),
          nationText(player.nationality),
          formatPositions(positions),
          ...(by === undefined ? [] : [`row ${by + 1} already updates them`]),
        ].join(' · '),
      }
    },
  )
  return [
    { key: 'auto', label: 'Match by name', detail: auto },
    ...players,
    { key: 'new', label: 'Add as a new player', search: 'create new' },
  ]
}
