// The registration row under the shell header (ADR 0024 §2, ADR 0029 §6): one
// limit per limit that has a value, Squad always, each with its count, how it
// stands and a hint in plain words. Pure, so the words are tested in node.
import type { RegistrationStatus } from '@thoross/fm-squad-planner-design-system'
import type { LimitStatus, Registration } from './registration.ts'
import { LIMITS, type Limit } from './season-fields.ts'

export interface RowBox {
  readonly key: Limit['key']
  readonly name: string
  readonly count: number
  readonly unknown: number
  readonly limit: number | null
  readonly minimum: boolean
  readonly status: RegistrationStatus
  /** `7 places free`, `1 short`, `1 unknown`; empty with nothing to say. */
  readonly hint: string
}

const SHORT_LABELS: Record<Limit['key'], string> = {
  squad: 'Squad',
  foreign: 'Foreign',
  homegrown_club: 'HG club',
  homegrown_nation: 'HG nation',
  loaned_in: 'Loan in',
  loaned_out: 'Loan out',
}

const STATUS: Record<LimitStatus, RegistrationStatus> = {
  unset: 'unset',
  ok: 'ok',
  at: 'ok',
  maybe: 'maybe',
  over: 'broken',
  under: 'broken',
}

const places = (n: number) => (n === 1 ? '1 place' : `${n} places`)

function hintOf(
  limit: Limit,
  { limit: value, count, unknown, status }: Registration[Limit['key']],
) {
  if (status === 'maybe' || (status === 'unset' && unknown > 0)) {
    return `${unknown} unknown`
  }
  if (value === null) {
    return ''
  }
  if (limit.kind === 'min') {
    return count < value ? `${value - count} short` : 'Met'
  }
  if (count > value) {
    return `${count - value} over`
  }
  return count === value ? 'No places free' : `${places(value - count)} free`
}

/** The limits that have a value, and Squad always. */
export function rowBoxes(counted: Registration): RowBox[] {
  return LIMITS.filter((limit) => limit.key === 'squad' || counted[limit.key].limit !== null).map(
    (limit) => {
      const limitCount = counted[limit.key]
      return {
        key: limit.key,
        name: SHORT_LABELS[limit.key],
        count: limitCount.count,
        unknown: limitCount.unknown,
        limit: limitCount.limit,
        minimum: limit.kind === 'min',
        status: STATUS[limitCount.status],
        hint: hintOf(limit, limitCount),
      }
    },
  )
}
