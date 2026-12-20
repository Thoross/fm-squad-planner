import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { roleNameOf } from '#lib/depth-chart/operations.ts'
import { OPTIONAL_FIELDS, type CanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import { compareCurrentAbility, type RatedCurrentAbility } from '#lib/ratings/compare.ts'
import type { DiffField, FieldChange, Potential, RowEdits } from './propose.ts'

/**
 * What the row changes on the player: only supplied values, and only those
 * that differ (server ADR 0008 §7). Positions compare as a set.
 */
export function diffOf(row: CanonicalRow, member: PlayerWithPositions): FieldChange[] {
  const { player, positions } = member
  const changes: FieldChange[] = []
  const plain = (field: DiffField, from: unknown, to: unknown) =>
    changes.push({ field, from, to, lower: false, comparable: true })

  if (row.name !== player.name) {
    plain('name', player.name, row.name)
  }
  const stored = new Set(positions)
  if (
    row.positions.length !== stored.size ||
    row.positions.some((code) => !stored.has(code as SlotCode))
  ) {
    plain('positions', positions, row.positions)
  }
  const fromCa: RatedCurrentAbility = {
    current_ability_stars: player.current_ability_stars,
    current_ability_scale: player.current_ability_scale,
  }
  const toCa: RatedCurrentAbility = {
    current_ability_stars: row.current_ability_stars,
    current_ability_scale: row.current_ability_scale,
  }
  const ca = compareCurrentAbility(toCa, fromCa)
  if (!ca.comparable || ca.difference !== 0) {
    changes.push({
      field: 'current_ability',
      from: fromCa,
      to: toCa,
      lower: ca.comparable && ca.difference < 0,
      comparable: ca.comparable,
    })
  }
  const fromPa: Potential = { floor: player.potential_floor, ceiling: player.potential_ceiling }
  const toPa: Potential = { floor: row.potential_floor, ceiling: row.potential_ceiling }
  if (fromPa.floor !== toPa.floor || fromPa.ceiling !== toPa.ceiling) {
    changes.push({
      field: 'potential',
      from: fromPa,
      to: toPa,
      lower: toPa.floor < fromPa.floor || toPa.ceiling < fromPa.ceiling,
      comparable: true,
    })
  }
  for (const field of OPTIONAL_FIELDS) {
    const to = row[field]
    // A best role is stored `<group>::<name>`; the file may name the role alone.
    const sameRole =
      field === 'best_role' &&
      typeof to === 'string' &&
      player.best_role !== null &&
      roleNameOf(to) === roleNameOf(player.best_role)
    if (to !== undefined && to !== player[field] && !sameRole) {
      plain(field, player[field], to)
    }
  }
  return changes
}

/** *Keep <old value>*: the stored value written back as an edit, so the field drops out of the diff. */
export function keepEdit(change: FieldChange): RowEdits {
  return fieldsForChange(change.field, change.from)
}

/** Expand comparison fields into the columns the importer stores. */
export function fieldsForChange(field: DiffField, value: unknown): RowEdits {
  switch (field) {
    case 'current_ability': {
      const ability = value as RatedCurrentAbility
      return {
        current_ability_stars: ability.current_ability_stars,
        current_ability_scale: ability.current_ability_scale,
      }
    }
    case 'potential': {
      const potential = value as Potential
      return { potential_floor: potential.floor, potential_ceiling: potential.ceiling }
    }
    case 'positions':
      return { positions: [...(value as readonly string[])] }
    default:
      return { [field]: value }
  }
}

/**
 * The fields `row` gives a value for, as the diff counts them: the four every
 * row has, then each optional field it supplies. A field it leaves out is never
 * cleared, so it isn't counted.
 */
export function suppliedFields(row: CanonicalRow): DiffField[] {
  return [
    'name',
    'positions',
    'current_ability',
    'potential',
    ...OPTIONAL_FIELDS.filter((field) => row[field] !== undefined),
  ]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** `change` was kept and `edits` still holds the stored value, so *Keeping … · Undo* still applies. */
export function stillKept(change: FieldChange, edits: RowEdits): boolean {
  return Object.entries(keepEdit(change)).every(([key, value]) =>
    same(edits[key as keyof RowEdits], value),
  )
}

/** *Undo* a Keep: drop the edit it wrote, so the file's value applies again. */
export function undoKeep(change: FieldChange, edits: RowEdits): RowEdits {
  const keys = new Set(Object.keys(keepEdit(change)))
  return Object.fromEntries(Object.entries(edits).filter(([key]) => !keys.has(key)))
}
