// How a rating is shown: its text forms, its screen-reader label, the half
// stars it draws and half-star rounding. Components never round or format a
// rating themselves (client ticket 03, ADR 0018 §3).
import type { CurrentAbilityScale } from '@thoross/fm-squad-planner-shared'

/**
 * FM never draws an all-hollow rating, so a stored 0 is drawn, written and
 * read as half a star. Display only: the stored 0 stays valid data, and
 * comparisons, averages and sorting use it unchanged.
 */
export function displayedStars(stored: number): number {
  return Math.max(0.5, stored)
}

/** The nearest half star, with ties rounded up: 3.25 → 3.5. */
export function roundToHalf(value: number): number {
  return Math.floor(value * 2 + 0.5) / 2
}

/**
 * `3.5`: a star figure with no scale, as drawn. One end of a potential ability
 * reads this way on its own slider.
 */
export function starFigure(stored: number): string {
  return String(displayedStars(stored))
}

const SCALE_MARK: Record<CurrentAbilityScale, string> = { first_team: 'FT', youth: 'Y' }
const SCALE_NAME: Record<CurrentAbilityScale, string> = {
  first_team: 'first-team scale',
  youth: 'youth scale',
}

/** `3.5 Y`, `4 FT`. The rating's accessible name, shown on hover and focus. */
export function currentAbilityText(stars: number, scale: CurrentAbilityScale): string {
  return `${starFigure(stars)} ${SCALE_MARK[scale]}`
}

/** `2–4.5`, or `3.5` when the potential ability is fixed. */
export function potentialAbilityText(floor: number, ceiling: number): string {
  return isFixed(floor, ceiling) ? starFigure(floor) : `${starFigure(floor)}–${starFigure(ceiling)}`
}

/** `Current ability 3.5 of 5 stars, youth scale`. */
export function currentAbilityLabel(stars: number, scale: CurrentAbilityScale): string {
  return `Current ability ${starFigure(stars)} of 5 stars, ${SCALE_NAME[scale]}`
}

/** `Potential 2 to 4.5 of 5 stars`, or `Potential 3 of 5 stars` when fixed. */
export function potentialAbilityLabel(floor: number, ceiling: number): string {
  return isFixed(floor, ceiling)
    ? `Potential ${starFigure(floor)} of 5 stars`
    : `Potential ${starFigure(floor)} to ${starFigure(ceiling)} of 5 stars`
}

// Judged on the drawn values, so 0–0.5 reads as fixed, as it is drawn.
function isFixed(floor: number, ceiling: number): boolean {
  return displayedStars(floor) === displayedStars(ceiling)
}

/**
 * What one half star shows. Youth-scaled current ability and potential
 * headroom are the same grey, told apart by column, as in FM.
 */
export type StarHalf = 'gold' | 'youth' | 'headroom' | 'empty'

/** The ten half stars of a current ability, left to right. */
export function currentAbilityHalves(stars: number, scale: CurrentAbilityScale): StarHalf[] {
  const filled: StarHalf = scale === 'first_team' ? 'gold' : 'youth'
  return tenHalves((v) => (v <= displayedStars(stars) ? filled : 'empty'))
}

/** The ten half stars of a potential ability: gold to the floor, headroom to the ceiling. */
export function potentialAbilityHalves(floor: number, ceiling: number): StarHalf[] {
  return tenHalves((v) =>
    v <= displayedStars(floor) ? 'gold' : v <= displayedStars(ceiling) ? 'headroom' : 'empty',
  )
}

/** The ten half stars, each drawn by `halfAt` from the value it reaches: 0.5, 1, … 5. */
function tenHalves(halfAt: (reaches: number) => StarHalf): StarHalf[] {
  return Array.from({ length: 10 }, (_, i) => halfAt((i + 1) / 2))
}

/**
 * An average to one decimal, rounded half up as it reads. The nudge keeps a
 * mean such as 1.45, held as 1.4499…, from reading as 1.4.
 */
export function oneDecimal(value: number): string {
  return (Math.round(value * 10 + 1e-9) / 10).toFixed(1)
}

/** `18 players`, `1 first-team player`: a count of players, described by `qualifiers`. */
function playerCount(count: number, ...qualifiers: string[]): string {
  return [count, ...qualifiers, count === 1 ? 'player' : 'players'].join(' ')
}

/** `avg 3.3 · 18 players`: an ability average's text form (ADR 0018 §3). */
export function averageText(value: number, count: number): string {
  return `avg ${oneDecimal(value)} · ${playerCount(count)}`
}

/** `Average 3.3 of 5 stars over 18 first-team players`. */
export function averageLabel(value: number, count: number): string {
  return `Average ${oneDecimal(value)} of 5 stars over ${playerCount(count, 'first-team')}`
}

/** `2 youth players not included.`: the count that stands beside the averages. */
export function notAveragedText(youthCount: number): string {
  return `${playerCount(youthCount, 'youth')} not included.`
}

/** `Averaged across 17 first-team players.`: who the averages cover. */
export function averagedText(count: number): string {
  return `Averaged across ${playerCount(count, 'first-team')}.`
}

/** `3.2–3.7`: an averaged potential's two ends, each to one decimal. */
export function averageRangeText(floor: number, ceiling: number): string {
  return `${oneDecimal(floor)}–${oneDecimal(ceiling)}`
}

/** `avg 3.2–3.7 · 17 players`: an averaged potential's text form. */
export function averagePotentialText(floor: number, ceiling: number, count: number): string {
  return `avg ${averageRangeText(floor, ceiling)} · ${playerCount(count)}`
}

/** `Average potential 3.2 to 3.7 of 5 stars over 17 first-team players`. */
export function averagePotentialLabel(floor: number, ceiling: number, count: number): string {
  return `Average potential ${oneDecimal(floor)} to ${oneDecimal(ceiling)} of 5 stars over ${playerCount(count, 'first-team')}`
}

/**
 * A rating as one value: current ability with its scale, a potential ability
 * range, or an ability average, or a potential range averaged, over `count`
 * first-team players.
 */
export type Rating =
  | { kind: 'current_ability'; stars: number; scale: CurrentAbilityScale }
  | { kind: 'potential_ability'; floor: number; ceiling: number }
  | { kind: 'average'; value: number; count: number }
  | { kind: 'average_potential'; floor: number; ceiling: number; count: number }

/** Everything a rating draws and says, in one place. */
export type RatingDisplay = { halves: StarHalf[]; text: string; label: string }

export function ratingDisplay(rating: Rating): RatingDisplay {
  if (rating.kind === 'average') {
    // Averages cover first-team players, so they draw gold, to the nearest half.
    const { value, count } = rating
    return {
      halves: currentAbilityHalves(roundToHalf(value), 'first_team'),
      text: averageText(value, count),
      label: averageLabel(value, count),
    }
  }
  if (rating.kind === 'average_potential') {
    const { floor, ceiling, count } = rating
    return {
      halves: potentialAbilityHalves(roundToHalf(floor), roundToHalf(ceiling)),
      text: averagePotentialText(floor, ceiling, count),
      label: averagePotentialLabel(floor, ceiling, count),
    }
  }
  if (rating.kind === 'current_ability') {
    const { stars, scale } = rating
    return {
      halves: currentAbilityHalves(stars, scale),
      text: currentAbilityText(stars, scale),
      label: currentAbilityLabel(stars, scale),
    }
  }
  const { floor, ceiling } = rating
  return {
    halves: potentialAbilityHalves(floor, ceiling),
    text: potentialAbilityText(floor, ceiling),
    label: potentialAbilityLabel(floor, ceiling),
  }
}
