import type { Rejection } from '@thoross/fm-squad-planner-shared'
import type { Entry } from './draft.ts'

/** The form's accordion sections, in order (ADR 0006 §2, amended). */
const SECTIONS = ['details', 'ratings', 'positions', 'contract', 'status'] as const
export type Section = (typeof SECTIONS)[number]

const OPEN_SECTION_COUNT: Record<Entry, number> = { add: 3, sign: 4, edit: SECTIONS.length }

/** The sections open on entry: all of them to edit, and all but the last two to add. */
export function openOnEntry(entry: Entry): Section[] {
  return SECTIONS.slice(0, OPEN_SECTION_COUNT[entry])
}

/** The form's fields in Tab order, each with the section it sits in. */
const FIELD_SECTIONS = [
  ['name', 'details'],
  ['age', 'details'],
  ['nationality', 'details'],
  ['current_ability', 'ratings'],
  ['potential', 'ratings'],
  ['positions', 'positions'],
  ['best_position', 'positions'],
  ['contract_expiry', 'contract'],
  ['wage', 'contract'],
  ['transfer_value', 'contract'],
  ['contract_type', 'contract'],
  ['playing_time', 'contract'],
  ['ownership', 'contract'],
  ['homegrown_status', 'contract'],
  ['counts_as_foreign', 'contract'],
  ['best_role', 'status'],
  ['hierarchy', 'status'],
  ['availability', 'status'],
  ['availability_note', 'status'],
  ['notes', 'status'],
] as const satisfies readonly (readonly [string, Section])[]

/** A field of the form; `form` is where a refusal that owns no field shows. */
export type FieldKey = (typeof FIELD_SECTIONS)[number][0] | 'form'

const FIELDS: readonly FieldKey[] = FIELD_SECTIONS.map(([field]) => field)

/** The section a field sits in, so a refused save can open it first. */
export function sectionOf(field: FieldKey): Section | null {
  return FIELD_SECTIONS.find(([key]) => key === field)?.[1] ?? null
}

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

/** Where focus goes after a refused save: the first invalid field in Tab order. */
export function firstInvalid(rejections: readonly Rejection[]): FieldKey | null {
  const owners = new Set(rejections.map((r) => fieldOf(r.path)))
  return FIELDS.find((field) => owners.has(field)) ?? (owners.size > 0 ? 'form' : null)
}
