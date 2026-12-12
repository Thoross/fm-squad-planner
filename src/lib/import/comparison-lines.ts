// The two sides of the import review's comparison, formatted in column order.
import { nationOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { normaliseName, type CanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import {
  currentAbilityText,
  potentialAbilityText,
} from '@thoross/fm-squad-planner-design-system/values'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import { formatPositions } from '#lib/positions/notation.ts'
import { sameCurrentAbility, type RatedCurrentAbility } from '#lib/ratings/compare.ts'
import type { Answer, Cell, ComparisonLine } from './comparison.ts'

/** Who the review compares: a file row or a squad player, as six values. */
interface Values {
  readonly name: string
  readonly age: number | null | undefined
  readonly nationality: string | null | undefined
  readonly positions: readonly SlotCode[]
  readonly ca: RatedCurrentAbility
  readonly potential: string
}

function valuesOf(
  player: CanonicalRow | PlayerWithPositions['player'],
  positions: readonly SlotCode[],
): Values {
  return {
    name: player.name,
    age: player.age,
    nationality: player.nationality,
    positions,
    ca: {
      current_ability_stars: player.current_ability_stars,
      current_ability_scale: player.current_ability_scale,
    },
    potential: potentialAbilityText(player.potential_floor, player.potential_ceiling),
  }
}

export const rowValues = (row: CanonicalRow) => valuesOf(row, row.positions as readonly SlotCode[])
export const playerValues = ({ player, positions }: PlayerWithPositions) =>
  valuesOf(player, positions)

export const dash = (value: unknown) => String(value ?? '—')
export const nationText = (code: string | null | undefined) =>
  // A validated row or a stored player only ever holds a known code.
  code === null || code === undefined ? '—' : nationOf(code)!.name

/**
 * Each value as text, bold where it equals `against`'s. Names match as the
 * import matches them, and current ability only through `ratings/`.
 */
function cellsOf(values: Values, against: Values | null): Cell[] {
  const texts = (v: Values) => [
    v.name,
    dash(v.age),
    nationText(v.nationality),
    formatPositions(v.positions),
    currentAbilityText(v.ca.current_ability_stars, v.ca.current_ability_scale),
    v.potential,
  ]
  const mine = texts(values)
  if (against === null) {
    return mine.map((text) => ({ text, same: false }))
  }
  const theirs = texts(against)
  const same = (i: number) => {
    switch (i) {
      case 0:
        return normaliseName(values.name) === normaliseName(against.name)
      case 4:
        return sameCurrentAbility(values.ca, against.ca)
      default:
        return mine[i] === theirs[i]
    }
  }
  return mine.map((text, i) => ({ text, same: same(i) }))
}

export const line = (
  label: string,
  values: Values,
  against: Values | null,
  answers: readonly Answer[] = [],
  struck = false,
): ComparisonLine => ({ label, cells: cellsOf(values, against), struck, answers })
