// A row's fields in the detail pane (ADR 0016 §4): the create form's controls
// over what the file says with the user's edits on top. Every change is an
// edit over the raw row (ADR 0014 §3), so the row re-validates and re-matches
// as it changes. There is no name field: a name is how a row is matched.
import type { CurrentAbilityScale, Rejection } from '@thoross/fm-squad-planner-shared'
import {
  isNationCode,
  isSlotCode,
  type NationCode,
  type SlotCode,
} from '@thoross/fm-squad-planner-shared/catalogue'
import type { CanonicalField } from '@thoross/fm-squad-planner-shared/import-format'
import type { RowEdits } from './propose.ts'

/** The controls' values, as the create form's controls hold them. */
export interface RowFields {
  readonly age: number | null
  readonly nationality: NationCode | null
  readonly positions: SlotCode[]
  readonly stars: number | null
  readonly scale: CurrentAbilityScale
  readonly floor: number | null
  /** `null` for a fixed potential, as the potential sliders hold one. */
  readonly ceiling: number | null
  /** The Starting XI slot (ADR 0014 §7). */
  readonly selectedSlot: SlotCode | null
}

/** The pane's fields, each owning the rejections on its columns. */
export type PaneField =
  | 'age'
  | 'nationality'
  | 'positions'
  | 'current_ability'
  | 'potential'
  | 'selected_slot'

const OWNER: Partial<Record<CanonicalField, PaneField>> = {
  age: 'age',
  nationality: 'nationality',
  positions: 'positions',
  current_ability_stars: 'current_ability',
  current_ability_scale: 'current_ability',
  potential_floor: 'potential',
  potential_ceiling: 'potential',
  selected_slot: 'selected_slot',
}

/** The field a rejection goes under, or `null` when the pane has no control for it. */
export function paneFieldOf(rejection: Rejection): PaneField | null {
  return OWNER[rejection.path[0] as CanonicalField] ?? null
}

/** The row's values with the edits over them. A value a control can't hold reads as empty. */
export function rowFieldsOf(raw: unknown, edits: RowEdits): RowFields {
  const row: Record<string, unknown> = {
    ...(typeof raw === 'object' && raw !== null ? raw : {}),
    ...edits,
  }
  const number = (value: unknown) => (typeof value === 'number' ? value : null)
  const floor = number(row.potential_floor)
  const ceiling = number(row.potential_ceiling)
  const slot = row.selected_slot
  return {
    age: number(row.age),
    nationality:
      typeof row.nationality === 'string' && isNationCode(row.nationality) ? row.nationality : null,
    positions: Array.isArray(row.positions)
      ? row.positions.filter(
          (code): code is SlotCode => typeof code === 'string' && isSlotCode(code),
        )
      : [],
    stars: number(row.current_ability_stars),
    scale: row.current_ability_scale === 'youth' ? 'youth' : 'first_team',
    floor,
    ceiling: ceiling === floor ? null : ceiling,
    selectedSlot: typeof slot === 'string' && isSlotCode(slot) ? slot : null,
  }
}

/** A cleared control removes the column, since a row's absent value is absent, never `null`. */
const value = (v: unknown) => (v === null ? undefined : v)

/** The edit each control's change makes, given the fields as they were. */
const EDITS: { [K in keyof RowFields]: (fields: RowFields, next: RowFields[K]) => RowEdits } = {
  age: (_, next) => ({ age: value(next) }),
  nationality: (_, next) => ({ nationality: value(next) }),
  positions: (_, next) => ({ positions: [...next] }),
  stars: (_, next) => ({ current_ability_stars: value(next) }),
  scale: (_, next) => ({ current_ability_scale: next }),
  // A fixed potential's ceiling is its floor, so it moves with it.
  floor: (fields, next) =>
    fields.ceiling === null
      ? { potential_floor: value(next), potential_ceiling: value(next) }
      : { potential_floor: value(next) },
  ceiling: (fields, next) => ({ potential_ceiling: value(next ?? fields.floor) }),
  selectedSlot: (_, next) => ({ selected_slot: value(next) }),
}

/** The edit one control's change makes. */
export function editOf<K extends keyof RowFields>(
  fields: RowFields,
  key: K,
  next: RowFields[K],
): RowEdits {
  return EDITS[key](fields, next)
}
