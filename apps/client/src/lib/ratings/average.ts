// The squad's ability averages (ADR 0018 §3). Like comparing, averaging
// current ability is this module's alone: a youth star means something else,
// so all three figures cover the first-team-scaled players, and the youth
// count stands beside them.
import type { RatedCurrentAbility } from './compare.ts'

/** A player's ratings, as a player stores them. */
export interface RatedPlayer extends RatedCurrentAbility {
  readonly potential_floor: number
  readonly potential_ceiling: number
}

export type AbilityAverages = {
  /** The first-team-scaled players the averages cover. */
  count: number
  youth_count: number
  /** Unrounded means of the stored values, `null` when `count` is 0. */
  current: number | null
  floor: number | null
  ceiling: number | null
}

export function averageAbility(players: readonly RatedPlayer[]): AbilityAverages {
  const firstTeam = players.filter((p) => p.current_ability_scale === 'first_team')
  const count = firstTeam.length
  const mean = (stars: (p: RatedPlayer) => number) =>
    count === 0 ? null : firstTeam.reduce((sum, p) => sum + stars(p), 0) / count
  return {
    count,
    youth_count: players.length - count,
    current: mean((p) => p.current_ability_stars),
    floor: mean((p) => p.potential_floor),
    ceiling: mean((p) => p.potential_ceiling),
  }
}
