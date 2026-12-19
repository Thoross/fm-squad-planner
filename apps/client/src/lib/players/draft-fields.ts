import type { Rejection } from '@thoross/fm-squad-planner-shared'

/**
 * The form's fields in Tab order: the left column (player, ratings, positions,
 * status and notes), then the right panel (registration, contract).
 */
const FIELDS = [
  'name',
  'age',
  'nationality',
  'current_ability',
  'potential',
  'positions',
  'best_position',
  'best_role',
  'playing_time',
  'hierarchy',
  'availability',
  'availability_note',
  'notes',
  'counts_as_foreign',
  'homegrown_status',
  'contract_type',
  'ownership',
  'contract_expiry',
  'wage',
  'transfer_value',
] as const

/** A field of the form; `form` is where a refusal that owns no field shows. */
export type FieldKey = (typeof FIELDS)[number] | 'form'

/** Which form field a stored column's refusal belongs to, where they differ. */
const FIELD_OF_COLUMN = new Map<string, FieldKey>([
  ...FIELDS.map((field) => [field, field] as const),
  ['current_ability_stars', 'current_ability'],
  ['current_ability_scale', 'current_ability'],
  ['potential_floor', 'potential'],
  ['potential_ceiling', 'potential'],
  ['wage_amount', 'wage'],
  ['wage_period', 'wage'],
  ['transfer_value_low', 'transfer_value'],
  ['transfer_value_high', 'transfer_value'],
])

/** The field that owns a rejection's path, where it is shown. */
export function fieldOf(path: readonly (string | number)[]): FieldKey {
  return FIELD_OF_COLUMN.get(String(path[0])) ?? 'form'
}

/** The fields that rejections belong to, each once, in Tab order; `form` last. */
export function invalidFields(rejections: readonly Rejection[]): FieldKey[] {
  const owners = new Set(rejections.map((r) => fieldOf(r.path)))
  return [...FIELDS, 'form' as const].filter((field) => owners.has(field))
}

/** Where focus goes after a refused save: the first invalid field in Tab order. */
export function firstInvalid(rejections: readonly Rejection[]): FieldKey | null {
  return invalidFields(rejections)[0] ?? null
}
