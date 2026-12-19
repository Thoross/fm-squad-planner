// A conflict's reload (ADR 0014 §8, ADR 0016 §6). The proposal recomputes on
// its own once the save is reloaded; this says what each row did before and
// does now, which rows the reload changed, and what changed elsewhere, so the
// review can mark those rows ↻ and block until each is checked.
import type { ConflictRow } from '@thoross/fm-squad-planner-shared'
import {
  FIELD_LABELS,
  valueText,
  type ClubSlice,
  type Proposal,
  type ProposedRow,
} from './propose.ts'

/** A proposal and the squad it was proposed against. */
export interface Reviewed {
  readonly proposal: Proposal
  readonly slice: ClubSlice
}

const NEEDS_DECISION = {
  collision: 'another row matches the same player',
  target_gone: 'the chosen player was deleted',
} as const

/** What a row does, in the reload box's words: `matches Eberechi Eze, no changes`. */
export function rowSummary(row: ProposedRow, slice: ClubSlice): string {
  if (!row.included) {
    return 'isn’t imported'
  }
  const name = (id: string) => slice.players.find((m) => m.player.id === id)!.player.name
  switch (row.group) {
    case 'rejected':
      return 'won’t be imported until fixed'
    case 'add':
      return row.possible_match === null
        ? 'adds a new player'
        : `adds a new player, or could be ${name(row.possible_match)}`
    case 'update': {
      if (row.diff.length === 0) {
        return `matches ${name(row.player_id)}, no changes`
      }
      const changes = row.diff.map(
        (c) =>
          `${FIELD_LABELS[c.field]} ${valueText(c.field, c.from, slice.currency)} → ${valueText(c.field, c.to, slice.currency)}`,
      )
      return `updates ${name(row.player_id)}: ${changes.join(', ')}`
    }
    case 'ambiguous':
      return `needs a decision: ${
        row.reason === 'several'
          ? `${row.candidates.length} players in your squad share the name`
          : NEEDS_DECISION[row.reason]
      }`
  }
}

/**
 * The rows whose proposal the reload changed, each with what it did before.
 * A row counts as changed when what it does reads differently.
 */
export function reloadMarks(before: Reviewed, after: Reviewed): Map<number, string> {
  const marks = new Map<number, string>()
  for (const now of after.proposal.rows) {
    const was = rowSummary(before.proposal.rows[now.index]!, before.slice)
    if (was !== rowSummary(now, after.slice)) {
      marks.set(now.index, was)
    }
  }
  return marks
}

/**
 * What changed elsewhere, from the conflict's `stale` and `gone` rows: a
 * player by name where one can be named, anything else counted.
 */
export function changedElsewhere(rows: readonly ConflictRow[], before: ClubSlice): string {
  const named: string[] = []
  let others = 0
  for (const row of rows) {
    if (row.entity !== 'player') {
      others += 1
    } else if (row.reason === 'stale') {
      named.push(`${(row.current as { name: string }).name} was edited`)
    } else {
      const player = before.players.find((m) => m.player.id === row.id)?.player
      named.push(`${player?.name ?? 'A player'} was deleted`)
    }
  }
  if (named.length === 0 && others === 0) {
    return 'Your save changed elsewhere.'
  }
  if (others > 0) {
    const verb = named.length === 0 && others > 1 ? 'were' : 'was'
    named.push(`${others} other ${others === 1 ? 'change' : 'changes'} ${verb} made`)
  }
  const last = named.pop()!
  return `${named.length > 0 ? `${named.join(', ')} and ` : ''}${last} elsewhere.`
}

/** The banner over the review, counting down the ↻ rows still to check. */
export function reloadBanner(elsewhere: string, unchecked: number): string {
  if (unchecked === 0) {
    return `${elsewhere} Every changed row has been checked. Import again when ready.`
  }
  const rows = unchecked === 1 ? 'row' : 'rows'
  return `${elsewhere} The review now reads against the save as it is: ${unchecked} ${rows} changed by the reload to check.`
}
