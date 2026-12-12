// A player's positions summarised in FM's notation over base positions
// (ADR 0015 §6): `D (RC), WB (R)`, `M/AM (C)`, `DM`. The summary drops detail on
// purpose; the grid is where the exact slots are seen and changed.
import {
  BASE_POSITIONS,
  baseOf,
  type BasePosition,
  type SlotCode,
} from '@thoross/fm-squad-planner-shared/catalogue'

type Side = 'R' | 'L' | 'C'

/** The order FM writes sides in: `D (RLC)`. */
const SIDE_ORDER: readonly Side[] = ['R', 'L', 'C']

/** FM writes these without sides, since each has only one. */
const SIDELESS = new Set(['GK', 'DM'])

/**
 * A base position split into FM's prefix and side: `DC` is `D` on `C`, `WBR` is
 * `WB` on `R`. A base with no side letter (`GK`, `DM`, `ST`) is its own prefix,
 * in the centre.
 */
function split(base: BasePosition): { prefix: string; side: Side } {
  const side = base.at(-1)
  return SIDE_ORDER.includes(side as Side)
    ? { prefix: base.slice(0, -1), side: side as Side }
    : { prefix: base, side: 'C' }
}

/**
 * FM's prefixes in pitch order, each with the base position of every side it
 * has, derived from the package's base positions rather than restated.
 */
const PREFIXES = BASE_POSITIONS.reduce((prefixes, base) => {
  const { prefix, side } = split(base)
  prefixes.set(prefix, { ...prefixes.get(prefix), [side]: base })
  return prefixes
}, new Map<string, Partial<Record<Side, BasePosition>>>())

/**
 * A set of slot codes as FM writes it. Any slot of a side counts for that side
 * (`DCR` alone is `D (C)`). Prefixes with the same sides merge when nothing is
 * written between them, so a prefix the set doesn't cover is no barrier: ADR
 * 0015 §6's own `WB/M/AM (R)` merges across DM, and `{DC, MC}` reads `D/M (C)`.
 * `GK` and `DM` carry no sides and never merge. A code the catalogue does not
 * define is ignored. The empty set is the empty string.
 */
export function formatPositions(codes: Iterable<SlotCode>): string {
  const bases = new Set<BasePosition | undefined>()
  for (const code of codes) {
    bases.add(baseOf(code))
  }
  const parts: { prefix: string; sides: string }[] = []

  for (const [prefix, sides] of PREFIXES) {
    // A side the prefix lacks is undefined, so the check is on the side's base
    // being defined as well as in the set: an unknown code adds undefined too.
    const covered = SIDE_ORDER.filter((side) => sides[side] && bases.has(sides[side])).join('')
    if (!covered) {
      continue
    }
    const last = parts.at(-1)
    const merges =
      last !== undefined &&
      last.sides === covered &&
      !SIDELESS.has(prefix) &&
      !SIDELESS.has(last.prefix)
    if (merges) {
      last.prefix += `/${prefix}`
    } else {
      parts.push({ prefix, sides: covered })
    }
  }

  return parts
    .map(({ prefix, sides }) => (SIDELESS.has(prefix) ? prefix : `${prefix} (${sides})`))
    .join(', ')
}
