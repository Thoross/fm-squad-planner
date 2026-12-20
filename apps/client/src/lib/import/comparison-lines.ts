// The two sides of the import review's comparison, formatted in column order.
import { nationOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import type { CanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import {
  currentAbilityText,
  potentialAbilityText,
} from '@thoross/fm-squad-planner-design-system/values'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import { formatPositions } from '#lib/positions/notation.ts'
import { sameCurrentAbility, type RatedCurrentAbility } from '#lib/ratings/compare.ts'
import { dayText } from '#lib/transfers/plan.ts'
import type { Answer, Cell, ComparisonLine } from './comparison.ts'
import { abilityRating } from './proposal-display.ts'

/** Who the review compares: a file row or a squad player. */
interface Values {
  readonly name: string
  readonly age: number | null | undefined
  readonly nationality: string | null | undefined
  readonly positions: readonly SlotCode[]
  readonly ca: RatedCurrentAbility
  readonly potential: { readonly floor: number; readonly ceiling: number }
  readonly contract: string | null | undefined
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
    potential: { floor: player.potential_floor, ceiling: player.potential_ceiling },
    contract: player.contract_expiry,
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
 * Age, nation, positions, current ability, potential and contract expiry, as
 * Figma 43-2's columns (`COLUMNS`), bold where equal to `against`'s. The name
 * is the line's label. Current ability matches only through `ratings/`.
 */
function cellsOf(values: Values, against: Values | null): Cell[] {
  const cells = (v: Values) => [
    { text: dash(v.age) },
    { text: nationText(v.nationality) },
    { text: formatPositions(v.positions) },
    {
      text: currentAbilityText(v.ca.current_ability_stars, v.ca.current_ability_scale),
      rating: abilityRating('current_ability', v.ca)!,
      same: (other: Values) => sameCurrentAbility(v.ca, other.ca),
    },
    {
      text: potentialAbilityText(v.potential.floor, v.potential.ceiling),
      rating: abilityRating('potential', v.potential)!,
    },
    { text: v.contract === null || v.contract === undefined ? '—' : dayText(v.contract) },
  ]
  const theirs = against === null ? null : cells(against)
  return cells(values).map(({ same, ...cell }, i) => ({
    ...cell,
    same: against !== null && (same ? same(against) : cell.text === theirs![i]!.text),
  }))
}

export const line = (
  label: string,
  values: Values,
  against: Values | null,
  answers: readonly Answer[] = [],
  struck = false,
): ComparisonLine => ({ label, cells: cellsOf(values, against), struck, answers })
