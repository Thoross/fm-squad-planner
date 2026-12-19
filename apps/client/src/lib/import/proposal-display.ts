// The review's labels for a proposal, shared by the diff and reload summaries.
import { playingTimeLabelOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import {
  currentAbilityText,
  potentialAbilityText,
} from '@thoross/fm-squad-planner-design-system/values'
import {
  CONTRACT_TYPE_LABELS,
  HIERARCHY_LABELS,
  HOMEGROWN_LABELS,
  OWNERSHIP_LABELS,
  WAGE_PERIOD_LABELS,
} from '#lib/players/draft.ts'
import { formatPositions } from '#lib/positions/notation.ts'
import { exactMoneyText } from '#lib/save/currency.ts'
import type { RatedCurrentAbility } from '#lib/ratings/compare.ts'
import type { DiffField, Potential, ProposedRow } from './propose.ts'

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

/**
 * A field's value as the diff writes it: the ratings' and positions' text
 * forms, amounts in the save's currency, `—` for none.
 */
export function valueText(field: DiffField, value: unknown, currency: string): string {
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
    case 'wage_amount':
    case 'transfer_value_low':
    case 'transfer_value_high':
      return exactMoneyText(value as number, currency)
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
