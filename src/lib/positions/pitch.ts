// What the positions grid does with a key or a click (ADR 0015 §1). Pure, so the
// component only wires events to it. A set of positions is an array of slot
// codes in catalogue order, which is the order every function here returns.
import {
  SLOT_CODES,
  positionGroupOf,
  slotCodesOf,
  type SlotCode,
} from '@thoross/fm-squad-planner-shared/catalogue'

/**
 * The 24 slot codes as FM's tactics screen lays them out: attack at the top,
 * the left side on the left. `null` is a gap.
 */
export const PITCH: readonly (readonly (SlotCode | null)[])[] = [
  [null, 'STL', 'ST', 'STR', null],
  ['AML', 'AMCL', 'AMC', 'AMCR', 'AMR'],
  ['ML', 'MCL', 'MC', 'MCR', 'MR'],
  ['WBL', 'DML', 'DM', 'DMR', 'WBR'],
  ['DL', 'DCL', 'DC', 'DCR', 'DR'],
  [null, null, 'GK', null, null],
]

/** How long after a letter the next one extends the type-ahead (`a` `m` `r`). */
export const TYPEAHEAD_WINDOW_MS = 800

export type Direction = 'up' | 'down' | 'left' | 'right'

const STEP: Record<Direction, readonly [number, number]> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
}

function rowAndColumnOf(code: SlotCode): readonly [number, number] {
  const row = PITCH.findIndex((cells) => cells.includes(code))
  return [row, PITCH[row].indexOf(code)]
}

/** The code `[row, col]` names, `undefined` off the pitch, `null` on a gap. */
const codeAt = (row: number, col: number) => PITCH[row]?.[col]

/** The cell nearest `col` in `row`, which always has one. */
function nearestIn(row: number, col: number): SlotCode {
  for (let distance = 1; ; distance++) {
    const code = codeAt(row, col - distance) ?? codeAt(row, col + distance)
    if (code) {
      return code
    }
  }
}

/**
 * Where the cursor lands moving from `code`: past gaps along the row, onto the
 * nearest cell when ↑/↓ meets a gap, and nowhere new at an edge.
 */
export function move(code: SlotCode, direction: Direction): SlotCode {
  const [dRow, dCol] = STEP[direction]
  let [row, col] = rowAndColumnOf(code)
  for (;;) {
    row += dRow
    col += dCol
    const next = codeAt(row, col)
    if (next === undefined) {
      return code
    }
    if (next) {
      return next
    }
    if (dRow !== 0) {
      return nearestIn(row, col)
    }
  }
}

const inCatalogueOrder = (codes: ReadonlySet<string>): SlotCode[] =>
  SLOT_CODES.filter((code) => codes.has(code))

/** The set with `code` added, or removed if it was in. */
export function toggle(codes: readonly SlotCode[], code: SlotCode): SlotCode[] {
  const next = new Set(codes)
  if (!next.delete(code)) {
    next.add(code)
  }
  return inCatalogueOrder(next)
}

/** The codes of `code`'s position group (`DCR` → `DC`, `DCR`, `DCL`); none for an unknown code. */
function groupOf(code: SlotCode): readonly SlotCode[] {
  const group = positionGroupOf(code)
  return group === undefined ? [] : slotCodesOf(group)
}

/**
 * The set with `code`'s whole group added, unless the whole group is already
 * in, when it is removed.
 */
export function toggleGroup(codes: readonly SlotCode[], code: SlotCode): SlotCode[] {
  const group = groupOf(code)
  const next = new Set(codes)
  const all = group.every((member) => next.has(member))
  for (const member of group) {
    if (all) {
      next.delete(member)
    } else {
      next.add(member)
    }
  }
  return inCatalogueOrder(next)
}

/** The set after a toggle of `code`, or of its whole group (Shift+Space, Shift+click). */
export const take = (codes: readonly SlotCode[], code: SlotCode, wholeGroup: boolean) =>
  (wholeGroup ? toggleGroup : toggle)(codes, code)

/**
 * Where the cursor sits as focus enters the grid: the first chosen code in
 * catalogue order (the order the set is kept in), or `GK` if none is chosen.
 */
export const entryCode = (codes: readonly SlotCode[]): SlotCode =>
  inCatalogueOrder(new Set(codes))[0] ?? 'GK'

/** The letters typed so far, and when the last one was. */
export type Typed = { text: string; at: number }

/**
 * The code a typed letter jumps to, if any, and what has been typed: the exact
 * code first, else the first code that starts with it. "First" is catalogue
 * order, not reading order, so `d` lands on `DC` and `m` on `MC` rather than on
 * the left-hand `DML` and `ML`; within a side pair it is FM's right-then-left,
 * so `w` lands on `WBR`.
 */
export function typeAhead(
  typed: Typed | null,
  letter: string,
  now: number,
): { code: SlotCode | undefined; typed: Typed } {
  const continuing = typed !== null && now - typed.at < TYPEAHEAD_WINDOW_MS
  const text = (continuing ? typed.text : '') + letter.toUpperCase()
  const code =
    SLOT_CODES.find((candidate) => candidate === text) ??
    SLOT_CODES.find((candidate) => candidate.startsWith(text))
  return { code, typed: { text, at: now } }
}
