// The registration row under the shell header (ADR 0024 §2): a box per limit
// that has a value, Squad always, each with its count and a text marker. Pure,
// so the words are tested in node.
import type { LimitStatus, Registration } from './registration.ts'
import { LIMITS, STATUS_WORDS, type Limit } from './season-fields.ts'

export interface RowBox {
  readonly key: Limit['key']
  readonly label: string
  /** `3+2?/4`, or the bare count for a Squad box with no limit. */
  readonly count: string
  /** `✓` passes, `?` is a maybe, `✕` is broken; nothing with no limit. */
  readonly marker: '' | '✓' | '?' | '✕'
  readonly status: LimitStatus
}

const SHORT_LABELS: Record<Limit['key'], string> = {
  squad: 'Squad',
  foreign: 'Foreign',
  homegrown_club: 'HG club',
  homegrown_nation: 'HG nation',
  loaned_in: 'Loan in',
  loaned_out: 'Loan out',
}

const MARKERS: Record<LimitStatus, RowBox['marker']> = {
  unset: '',
  ok: '✓',
  at: '✓',
  maybe: '?',
  over: '✕',
  under: '✕',
}

/** The limits that have a value, and Squad always. */
function shownLimits(counted: Registration): Limit[] {
  return LIMITS.filter((limit) => limit.key === 'squad' || counted[limit.key].limit !== null)
}

export function rowBoxes(counted: Registration): RowBox[] {
  return shownLimits(counted).map((limit) => {
    const limitCount = counted[limit.key]
    const unknown = limitCount.unknown > 0 ? `+${limitCount.unknown}?` : ''
    const ofLimit = limitCount.limit === null ? '' : `/${limitCount.limit}`
    return {
      key: limit.key,
      label: SHORT_LABELS[limit.key],
      count: `${limitCount.count}${unknown}${ofLimit}`,
      marker: MARKERS[limitCount.status],
      status: limitCount.status,
    }
  })
}

/** What the row, one control, is named: every box, in words. */
export function rowName(counted: Registration): string {
  const boxes = shownLimits(counted).map((limit) => {
    const limitCount = counted[limit.key]
    const unknown = limitCount.unknown > 0 ? ` and ${limitCount.unknown} unknown` : ''
    const label = SHORT_LABELS[limit.key]
    if (limitCount.status === 'unset') {
      return `${label} ${limitCount.count}${unknown}`
    }
    const ofLimit =
      limit.kind === 'min' ? `, at least ${limitCount.limit}` : ` of ${limitCount.limit}`
    return `${label} ${limitCount.count}${unknown}${ofLimit}, ${STATUS_WORDS[limitCount.status]}`
  })
  return `Registration, opens season settings: ${boxes.join('; ')}`
}
