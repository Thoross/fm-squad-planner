// Season settings' limits and toggles, and the words the live counter beside
// them reads (ADR 0024 §1). Pure, so the words are tested in node.
import type { Season } from '@thoross/fm-squad-planner-shared'
import {
  EXEMPT_REASONS,
  type ExemptReason,
  type LimitCount,
  type Registration,
} from './registration.ts'

type LimitKey = Exclude<keyof Registration, 'registered' | 'exempt' | 'unknown_age_counted'>

export interface Limit {
  readonly key: LimitKey
  readonly field: keyof Season & `${string}_${'max' | 'min'}`
  readonly label: string
  readonly kind: 'max' | 'min'
}

export const LIMITS: readonly Limit[] = [
  { key: 'squad', field: 'squad_max', label: 'Squad maximum', kind: 'max' },
  { key: 'foreign', field: 'foreign_player_max', label: 'Foreign players', kind: 'max' },
  { key: 'homegrown_club', field: 'homegrown_club_min', label: 'Homegrown at club', kind: 'min' },
  {
    key: 'homegrown_nation',
    field: 'homegrown_nation_min',
    label: 'Homegrown in nation',
    kind: 'min',
  },
  { key: 'loaned_in', field: 'loaned_in_max', label: 'Loaned in', kind: 'max' },
  { key: 'loaned_out', field: 'loaned_out_max', label: 'Loaned out', kind: 'max' },
]

const TOGGLE_LABELS: Record<ExemptReason, string> = {
  u21: 'Under-21s count',
  u18: 'Under-18s count',
  youth_contract: 'Youth contracts count',
  amateur_contract: 'Amateur contracts count',
  loaned_out: 'Loaned-out players count',
}

export interface Toggle {
  readonly reason: ExemptReason
  readonly field: (typeof EXEMPT_REASONS)[number][1]
  readonly label: string
}

/** The five toggles, in the order `registration` reports their reasons. */
export const TOGGLES: readonly Toggle[] = EXEMPT_REASONS.map(([reason, field]) => ({
  reason,
  field,
  label: TOGGLE_LABELS[reason],
}))

export const STATUS_WORDS = {
  ok: 'ok',
  at: 'at the limit',
  over: 'over',
  under: 'under',
  maybe: 'maybe',
} as const

/** `4 counted, 3 unknown · maybe`; a minimum reads `qualify`, and no limit judges nothing. */
export function liveCount(limit: Limit, counted: LimitCount): string {
  const unknown = counted.unknown > 0 ? `, ${counted.unknown} unknown` : ''
  const verb = limit.kind === 'min' ? 'qualify' : 'counted'
  const text = `${counted.count} ${verb}${unknown}`
  return counted.status === 'unset' ? text : `${text} · ${STATUS_WORDS[counted.status]}`
}

/** What a toggle does to the squad: on, its players count; off, it names whom it exempts. */
export function toggleText(on: boolean, exempted: readonly string[]): string {
  if (on) {
    return 'counted'
  }
  return exempted.length === 0
    ? 'exempts nobody'
    : `exempts ${exempted.length}: ${exempted.join(', ')}`
}

const REASON_WORDS: Record<ExemptReason, string> = {
  u21: 'under 21',
  u18: 'under 18',
  youth_contract: 'youth contract',
  amateur_contract: 'amateur contract',
  loaned_out: 'loaned out',
}

/** An exempt player's reasons in full, as the Exempt list gives them. */
export function exemptionText(reasons: readonly ExemptReason[]): string {
  const text = reasons.map((reason) => REASON_WORDS[reason]).join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
