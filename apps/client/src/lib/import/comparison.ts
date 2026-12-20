// How the review resolves a row (ADR 0016 §§2–3), as plain data the detail
// pane draws. An exception is answered in a comparison against the squad,
// since the list shows only the file and every exception is about the squad.
// Until it is answered there is no target select. A resolved row names its
// target, and Change offers the one select over every squad player.
import { normaliseName } from '@thoross/fm-squad-planner-shared/import-format'
import type { Rating, SelectOption } from '@thoross/fm-squad-planner-design-system'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import { formatPositions } from '#lib/positions/notation.ts'
import { dash, line, nationText, playerValues, rowValues } from './comparison-lines.ts'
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
  /** Current ability or potential, drawn as stars beside `text`. */
  readonly rating?: Rating
}

export interface ComparisonLine {
  readonly label: string
  /** Age, nation, positions, current ability, potential, contract expiry (`COLUMNS`). */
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

export const COLUMNS = [
  'Age',
  'Nation',
  'Positions',
  'Current ability',
  'Potential',
  'Contract expires',
] as const

/** The file row's line, compared against (Figma 43-2). */
const THIS_ROW = 'This row'

const answer = (label: string, index: number, change: Partial<RowDecision>): Answer => ({
  label,
  decisions: [{ index, change }],
})

/** Add the row as a new player, against one squad player or several. */
const NO_ADD = 'No, add as a new player'
const NEITHER = 'Neither: add as a new player'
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
  const candidateLine = (m: PlayerWithPositions) =>
    line(m.player.name, playerValues(m), file, [
      answer('This one', row.index, { target: { player_id: m.player.id } }),
    ])

  if (row.group === 'add' && row.possible_match !== null) {
    const near = players.get(row.possible_match)!
    return {
      caption: 'This looks new, but the name is close to someone in your squad. Same player?',
      lines: [
        line(THIS_ROW, file, null),
        line(near.player.name, playerValues(near), file, [
          answer('Same player', row.index, {
            target: { player_id: near.player.id },
          }),
        ]),
      ],
      answers: [answer(NO_ADD, row.index, { target: 'new' })],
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
        lines: [line(THIS_ROW, file, null), ...candidates.map(candidateLine)],
        answers: [answer(NEITHER, row.index, { target: 'new' })],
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
          line(player.player.name, squad, null),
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
          line(THIS_ROW, file, null),
          ...(chosen === undefined
            ? []
            : [
                line(
                  `${chosen.player.name}, your choice (deleted)`,
                  playerValues(chosen),
                  file,
                  [],
                  true,
                ),
              ]),
          ...candidates.map(candidateLine),
        ],
        answers: [
          answer(candidates.length === 1 ? NO_ADD : NEITHER, row.index, { target: 'new' }),
          keep,
        ],
      }
    }
  }
}

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

/**
 * Why an included exception needs you, said above its comparison (Figma
 * 43-2, 131-4), or `null` for a row that needs nothing.
 */
export function whyOf(row: ProposedRow, slice: ClubSlice): string | null {
  if (!row.included) {
    return null
  }
  if (row.group === 'add' && row.possible_match !== null) {
    const near = slice.players.find((m) => m.player.id === row.possible_match)!.player.name
    return `Nobody in your squad is called ${row.name}, but ${near} is close. Until you answer, this row adds a new player.`
  }
  if (row.group !== 'ambiguous') {
    return null
  }
  switch (row.reason) {
    case 'several': {
      const count = COUNT_WORDS[row.candidates.length] ?? String(row.candidates.length)
      return `${count} players in your squad are called ${row.name}, so the import can’t guess, and nothing imports until you pick one, add a new player, or untick the row.`
    }
    case 'collision':
      return 'Another row in this file matches the same player. Untick it to leave it out.'
    case 'target_gone':
      return 'The player you chose has been deleted. Untick it to leave it out.'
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
        name: 'a new player',
        how: row.via === 'chosen' ? 'your choice' : 'no one in your squad has this name',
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
