// The review's labels for a proposal: the diff, the reload summaries and *Arrives with*.
import { playingTimeLabelOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { OPTIONAL_FIELDS, type CanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import type { Rating } from '@thoross/fm-squad-planner-design-system'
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
  WAGE_PERIOD_SHORT_LABELS,
} from '#lib/players/draft.ts'
import { roleNameOf } from '#lib/depth-chart/operations.ts'
import { formatPositions } from '#lib/positions/notation.ts'
import { exactMoneyText } from '#lib/save/currency.ts'
import { dayText } from '#lib/transfers/plan.ts'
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
    case 'contract_expiry':
      return dayText(value as string)
    case 'best_role':
      return roleNameOf(value as string)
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
    // Figma 93-2: the pill says only that it is; the detail pane says why.
    case 'ambiguous':
      return { text: 'ambiguous', needsDecision: true }
    case 'rejected':
      return { text: 'won’t import', needsDecision: true }
  }
}

/**
 * Current ability or potential as a rating to draw as stars, from the diff's
 * value for that field; `null` for any other field, or no value.
 */
export function abilityRating(field: DiffField, value: unknown): Rating | null {
  if (value === null || value === undefined) {
    return null
  }
  if (field === 'current_ability') {
    const ca = value as RatedCurrentAbility
    return {
      kind: 'current_ability',
      stars: ca.current_ability_stars,
      scale: ca.current_ability_scale,
    }
  }
  if (field === 'potential') {
    const pa = value as Potential
    return { kind: 'potential_ability', floor: pa.floor, ceiling: pa.ceiling }
  }
  return null
}

/** One line of *Arrives with*: a rating draws as stars, everything else as text. */
export interface ArrivalLine {
  readonly label: string
  readonly text: string
  readonly rating?: Rating
}

// Age and nation are in the detail pane's header, and the wage line carries its period.
const NOT_LISTED = new Set<string>(['age', 'nationality', 'wage_period'])

/**
 * What a new player arrives with (Figma 47-2): both ratings, best position,
 * the Starting XI slot, then each other optional field the row supplies.
 */
export function arrivesWith(row: CanonicalRow, currency: string): ArrivalLine[] {
  const rated = (field: 'current_ability' | 'potential', value: unknown): ArrivalLine => ({
    label: FIELD_LABELS[field],
    text: valueText(field, value, currency),
    rating: abilityRating(field, value)!,
  })
  const field = (name: (typeof OPTIONAL_FIELDS)[number]): ArrivalLine => ({
    label: FIELD_LABELS[name],
    text:
      name === 'wage_amount'
        ? `${valueText(name, row[name], currency)} ${WAGE_PERIOD_SHORT_LABELS[row.wage_period!]}`
        : valueText(name, row[name], currency),
  })
  const given = OPTIONAL_FIELDS.filter((name) => row[name] !== undefined && !NOT_LISTED.has(name))
  return [
    rated('current_ability', {
      current_ability_stars: row.current_ability_stars,
      current_ability_scale: row.current_ability_scale,
    }),
    rated('potential', { floor: row.potential_floor, ceiling: row.potential_ceiling }),
    ...given.filter((name) => name === 'best_position').map(field),
    { label: 'Starting XI slot', text: row.selected_slot ?? 'Not in the starting eleven' },
    ...given.filter((name) => name !== 'best_position').map(field),
  ]
}
