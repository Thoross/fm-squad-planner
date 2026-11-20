// What the positions grid does with a key or a click (ADR 0015 §1). Pure, so the
// component only wires events to it. A set of positions is an array of slot
// codes in catalogue order, which is the order every function here returns.
import {
  BASE_POSITIONS,
  SLOT_CODES,
  type BasePosition,
  positionGroupOf,
  slotCodesOf,
  type SlotCode,
} from '@thoross/fm-squad-planner-shared/catalogue'

/** Codes laid out in rows, attack at the top and the left side on the left. `null` is a gap. */
export type Pitch = readonly (readonly (SlotCode | null)[])[]

/** The 24 slot codes as FM's tactics screen lays them out. */
export const PITCH: Pitch = [
  [null, 'STL', 'ST', 'STR', null],
  ['AML', 'AMCL', 'AMC', 'AMCR', 'AMR'],
  ['ML', 'MCL', 'MC', 'MCR', 'MR'],
  ['WBL', 'DML', 'DM', 'DMR', 'WBR'],
  ['DL', 'DCL', 'DC', 'DCR', 'DR'],
  [null, null, 'GK', null, null],
]

/**
 * The 14 base positions in the same places, with the side-of-centre slots
 * (`DCL`, `DCR`, `STL`, …) left as gaps. Those are slots a formation fills,
 * so a player's positions are picked here (ADR 0015 §1, amended).
 */
export const BASE_PITCH: Pitch = PITCH.map((row) =>
  row.map((code) => (code !== null && BASE_POSITIONS.includes(code as BasePosition) ? code : null)),
)

/** The codes a pitch shows, in catalogue order. */
const codesOn = (pitch: Pitch): SlotCode[] =>
  SLOT_CODES.filter((code) => pitch.some((row) => row.includes(code)))

/** How long after a letter the next one extends the type-ahead (`a` `m` `r`). */
export const TYPEAHEAD_WINDOW_MS = 800

export type Direction = 'up' | 'down' | 'left' | 'right'

const STEP: Record<Direction, readonly [number, number]> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
}

function rowAndColumnOf(pitch: Pitch, code: SlotCode): readonly [number, number] {
  const row = pitch.findIndex((cells) => cells.includes(code))
  return [row, pitch[row].indexOf(code)]
}

/** The code `[row, col]` names, `undefined` off the pitch, `null` on a gap. */
const codeAt = (pitch: Pitch, row: number, col: number) => pitch[row]?.[col]

/** The cell nearest `col` in `row`, which always has one. */
function nearestIn(pitch: Pitch, row: number, col: number): SlotCode {
  for (let distance = 1; ; distance++) {
    const code = codeAt(pitch, row, col - distance) ?? codeAt(pitch, row, col + distance)
    if (code) {
      return code
    }
  }
}

/**
 * Where the cursor lands moving from `code`: past gaps along the row, onto the
 * nearest cell when ↑/↓ meets a gap, and nowhere new at an edge.
 */
export function move(code: SlotCode, direction: Direction, pitch: Pitch = PITCH): SlotCode {
  const [dRow, dCol] = STEP[direction]
  let [row, col] = rowAndColumnOf(pitch, code)
  for (;;) {
    row += dRow
    col += dCol
    const next = codeAt(pitch, row, col)
    if (next === undefined) {
      return code
    }
    if (next) {
      return next
    }
    if (dRow !== 0) {
      return nearestIn(pitch, row, col)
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

/**
 * The codes of `code`'s position group that the pitch shows (`DCR` → `DC`,
 * `DCR`, `DCL`); none for an unknown code.
 */
function groupOf(code: SlotCode, pitch: Pitch): readonly SlotCode[] {
  const group = positionGroupOf(code)
  const shown = codesOn(pitch)
  return group === undefined ? [] : slotCodesOf(group).filter((member) => shown.includes(member))
}

/**
 * The set with `code`'s whole group added, unless the whole group is already
 * in, when it is removed.
 */
export function toggleGroup(
  codes: readonly SlotCode[],
  code: SlotCode,
  pitch: Pitch = PITCH,
): SlotCode[] {
  const group = groupOf(code, pitch)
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
export const take = (
  codes: readonly SlotCode[],
  code: SlotCode,
  wholeGroup: boolean,
  pitch: Pitch = PITCH,
) => (wholeGroup ? toggleGroup(codes, code, pitch) : toggle(codes, code))

/**
 * Where the cursor sits as focus enters the grid: the first chosen code the
 * pitch shows, in catalogue order (the order the set is kept in), or `GK` if
 * none is chosen.
 */
export const entryCode = (codes: readonly SlotCode[], pitch: Pitch = PITCH): SlotCode =>
  codesOn(pitch).find((code) => codes.includes(code)) ?? 'GK'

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
  pitch: Pitch = PITCH,
): { code: SlotCode | undefined; typed: Typed } {
  const continuing = typed !== null && now - typed.at < TYPEAHEAD_WINDOW_MS
  const text = (continuing ? typed.text : '') + letter.toUpperCase()
  const shown = codesOn(pitch)
  const code =
    shown.find((candidate) => candidate === text) ??
    shown.find((candidate) => candidate.startsWith(text))
  return { code, typed: { text, at: now } }
}
