// What the import review shows above and below its list (Figma 93-2): the
// status tabs, the footer's summary, and what Start again? says it drops.
import type { Decisions, ProposedRow } from './propose.ts'

export type ReviewTabKey = 'all' | 'needs' | 'updates' | 'adds' | 'unchanged' | 'not-imported'

export interface ReviewTab {
  readonly key: ReviewTabKey
  readonly label: string
  /** The row is on this tab; `needsYou` is the row's badge saying it needs a decision. */
  readonly shows: (row: ProposedRow, needsYou: boolean) => boolean
}

const updated = (r: ProposedRow) => r.included && r.group === 'update' && r.diff.length > 0

/** The tabs, in order. Updates, Adds, Unchanged and Not imported count as `countsOf` does. */
export const REVIEW_TABS: readonly ReviewTab[] = [
  { key: 'all', label: 'All', shows: () => true },
  { key: 'needs', label: 'Needs you', shows: (_, needsYou) => needsYou },
  { key: 'updates', label: 'Updates', shows: updated },
  { key: 'adds', label: 'Adds', shows: (r) => r.included && r.group === 'add' },
  {
    key: 'unchanged',
    label: 'Unchanged',
    shows: (r) => r.included && r.group === 'update' && r.diff.length === 0,
  },
  {
    key: 'not-imported',
    label: 'Not imported',
    shows: (r) => !r.included || r.group === 'rejected',
  },
]

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** `1 blocker · 2 optional reviews`, or `null` when nothing is left to look at. */
export function reviewSummary(blockers: number, optional: number): string | null {
  const parts = [
    ...(blockers > 0 ? [counted(blockers, 'blocker', 'blockers')] : []),
    ...(optional > 0 ? [counted(optional, 'optional review', 'optional reviews')] : []),
  ]
  return parts.length === 0 ? null : parts.join(' · ')
}

/**
 * Start again?'s description (Figma 100-2). A row is answered once it is left
 * out or given a target; every edit, kept or corrected, is a value changed.
 */
export function startAgainText(decisions: Decisions): string {
  const all = Object.values(decisions)
  const answered = all.filter((d) => !d.included || d.target !== 'auto').length
  const changed = all.reduce((n, d) => n + Object.keys(d.edits).length, 0)
  const lost = [
    ...(answered > 0 ? [`the ${counted(answered, 'row', 'rows')} you’ve answered`] : []),
    ...(changed > 0 ? [`the ${counted(changed, 'value', 'values')} you changed`] : []),
  ]
  const including = lost.length === 0 ? '' : `, including ${lost.join(' and ')},`
  return `Nothing from this file has been imported yet. Starting again drops this review${including} and takes you back to pick or paste a file.`
}
