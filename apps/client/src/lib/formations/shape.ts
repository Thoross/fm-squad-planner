// A formation's shape is a set of slot codes (ADR 0019). These are the pure
// rules every path shares, so no two can disagree: the one positions builder
// (§3), the name a set gets (§4), and what makes a set a formation (§5).
import { FORMATION_SIZE, type FormationPosition } from '@thoross/fm-squad-planner-shared'
import { positionGroupOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { PITCH } from '@thoross/fm-squad-planner-design-system/values'
import { PRESETS, type FormationPreset } from './presets.ts'

/** A position as a write creates it: the store sets the version and stamps. */
export type NewFormationPosition = Omit<FormationPosition, 'version' | 'created_at' | 'updated_at'>

/** The pitch's rows from the keeper up, each left to right. */
const ROWS_FROM_GK = [...PITCH].reverse()
const READING_ORDER = ROWS_FROM_GK.flat().filter((code) => code !== null)

/** `slots` as the grid reads them: `GK` first, then from defence upwards, left to right. */
export const inReadingOrder = (slots: Iterable<SlotCode>): SlotCode[] => {
  const chosen = new Set(slots)
  return READING_ORDER.filter((code) => chosen.has(code))
}

/**
 * A new formation's positions, one per slot: `depth` 2 and no roles, whatever
 * the path (§3), and `sort_order` in the grid's reading order.
 */
export function positionsFor(
  formationId: string,
  slots: Iterable<SlotCode>,
  mint: () => string = () => crypto.randomUUID(),
): NewFormationPosition[] {
  return inReadingOrder(slots).map((code, index) => ({
    id: mint(),
    formation_id: formationId,
    slot_code: code,
    position_group: positionGroupOf(code) as string,
    depth: 2,
    in_possession_role: null,
    out_of_possession_role: null,
    sort_order: index,
  }))
}

const sameSet = (a: readonly SlotCode[], b: ReadonlySet<SlotCode>) =>
  a.length === b.size && a.every((code) => b.has(code))

/** The preset whose slots are exactly `slots`, if any. */
export const presetMatching = (slots: Iterable<SlotCode>): FormationPreset | undefined => {
  const chosen = new Set(slots)
  return PRESETS.find((preset) => sameSet(preset.slots, chosen))
}

/**
 * ADR 0014's band name: the outfield slots counted per grid row from defence
 * upwards, empty rows skipped (`4-2-3-1`). No outfield slots name nothing.
 */
export const bandName = (slots: Iterable<SlotCode>): string => {
  const chosen = new Set(slots)
  return ROWS_FROM_GK.slice(1)
    .map((row) => row.filter((code) => code !== null && chosen.has(code)).length)
    .filter((count) => count > 0)
    .join('-')
}

/** What a set is called until the user names it: the matching preset, else its bands (§4). */
export const formationName = (slots: readonly SlotCode[]): string =>
  presetMatching(slots)?.name ?? bandName(slots)

const plural = (n: number) => (n === 1 ? 'position' : 'positions')

/**
 * Why `slots` can't be saved as a formation, or `null`: exactly eleven, one
 * of them `GK` (§5, the shared `formation_size` rule).
 */
export function shapeProblem(slots: readonly SlotCode[]): string | null {
  if (slots.length === 0) {
    return `Pick ${FORMATION_SIZE} positions.`
  }
  if (slots.length < FORMATION_SIZE) {
    const short = FORMATION_SIZE - slots.length
    return `Pick ${short} more ${plural(short)}.`
  }
  if (slots.length > FORMATION_SIZE) {
    const over = slots.length - FORMATION_SIZE
    return `Take ${over} ${plural(over)} off.`
  }
  return slots.includes('GK' as SlotCode) ? null : 'A formation needs a GK.'
}
