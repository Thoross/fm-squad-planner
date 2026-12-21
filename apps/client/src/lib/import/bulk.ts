// The review's Resolve all… menu (Figma 502-48511): one answer given to every
// row of a kind that has none yet. A row counts as unanswered by what the
// proposal says of it, so one already resolved or unticked is never touched,
// nor is one given a player that another row lands on too.
import type { Answer } from './comparison.ts'
import type { Decisions, ProposedRow, RowDecision } from './propose.ts'

export interface BulkAction extends Answer {
  /** What it did, once applied: `Left out 1 ambiguous row: Charlie Davies.` */
  readonly done: string
}

/** `label` applied to `rows`; `one` and `many` are what it did, `#` being the count. */
function action<Row extends ProposedRow>(
  label: string,
  rows: readonly Row[],
  change: (row: Row) => Partial<RowDecision>,
  one: string,
  many: string,
): BulkAction {
  const did = (rows.length === 1 ? one : many).replace('#', String(rows.length))
  return {
    label,
    decisions: rows.map((row) => ({ index: row.index, change: change(row) })),
    done: `${did}: ${rows.map((row) => row.name).join(', ')}.`,
  }
}

/** The menu's actions, in the groups its separators make. */
export function bulkActions(
  rows: readonly ProposedRow[],
  decisions: Decisions,
): readonly (readonly BulkAction[])[] {
  const included = rows.filter((row) => row.included)
  const chosen = (row: ProposedRow) => typeof decisions[row.index]?.target === 'object'
  const ambiguous = included.filter(
    (row) => row.group === 'ambiguous' && !(row.reason === 'collision' && chosen(row)),
  )
  const rejected = included.filter((row) => row.group === 'rejected')
  const matches = included.flatMap((row) =>
    row.group === 'add' && row.possible_match !== null
      ? [{ ...row, player_id: row.possible_match }]
      : [],
  )
  const asNew = () => ({ target: 'new' }) as const
  const leaveOut = () => ({ included: false })
  return [
    [
      action(
        'Add every ambiguous row as a new player',
        ambiguous,
        asNew,
        'Added # ambiguous row as a new player',
        'Added # ambiguous rows as new players',
      ),
      action(
        'Leave out every ambiguous row',
        ambiguous,
        leaveOut,
        'Left out # ambiguous row',
        'Left out # ambiguous rows',
      ),
    ],
    [
      // Two rows close to one player both land on them, and so turn ambiguous.
      action(
        'Use every possible match',
        matches,
        ({ player_id }) => ({ target: { player_id } }),
        'Matched # row to your squad',
        'Matched # rows to your squad',
      ),
      action(
        'Add every possible match as new',
        matches,
        asNew,
        'Added # possible match as new',
        'Added # possible matches as new',
      ),
    ],
    [
      action(
        'Leave out every row that won’t import',
        rejected,
        leaveOut,
        'Left out # row that won’t import',
        'Left out # rows that won’t import',
      ),
    ],
  ]
}
