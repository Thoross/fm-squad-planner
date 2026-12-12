import { positionGroupOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { PITCH } from '@thoross/fm-squad-planner-design-system/values'

/** Where each removed code's players go: an added code, or `null` for Nobody. */
export type Pairings = ReadonlyMap<SlotCode, SlotCode | null>

function cellOf(code: SlotCode): readonly [row: number, col: number] {
  const row = PITCH.findIndex((cells) => cells.includes(code))
  return [row, PITCH[row].indexOf(code)]
}

/**
 * How well `to` takes `from`'s players, smallest best: same position group
 * first, then the nearest grid cell, then the same side.
 */
function fit(from: SlotCode, to: SlotCode): readonly number[] {
  const [r1, c1] = cellOf(from)
  const [r2, c2] = cellOf(to)
  return [
    positionGroupOf(from) === positionGroupOf(to) ? 0 : 1,
    (r1 - r2) ** 2 + (c1 - c2) ** 2,
    Math.sign(c1 - 2) === Math.sign(c2 - 2) ? 0 : 1,
  ]
}

const byFit = (a: readonly number[], b: readonly number[]) =>
  a.reduce((order, value, i) => order || value - b[i], 0)

/**
 * The pre-filled pairings: each of `removed` with the added code that fits it
 * best, best fits first, and each added code taken once. Both lists come in
 * reading order, which breaks any tie.
 */
export function suggestPairings(
  removed: readonly SlotCode[],
  added: readonly SlotCode[],
): Map<SlotCode, SlotCode | null> {
  const candidates = removed
    .flatMap((from) => added.map((to) => ({ from, to, fit: fit(from, to) })))
    .sort((a, b) => byFit(a.fit, b.fit))
  const paired = new Map<SlotCode, SlotCode | null>()
  const taken = new Set<SlotCode>()
  for (const { from, to } of candidates) {
    if (!paired.has(from) && !taken.has(to)) {
      paired.set(from, to)
      taken.add(to)
    }
  }
  return new Map(removed.map((code) => [code, paired.get(code) ?? null]))
}
