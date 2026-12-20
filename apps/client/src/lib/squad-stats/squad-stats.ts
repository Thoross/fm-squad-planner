// Squad statistics (ADR 0018): one pure value over a club's current squad. No
// Svelte and no storage; `activeSave` holds it as one `$derived`. The
// population is the owned and on-loan players. Loaned-out players are only
// counted, a null field is counted as unknown and never guessed, and there is
// no foreign count, because foreignness is a league rule.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import {
  PLAYING_TIME_CATEGORIES,
  POSITION_GROUPS,
  nationOf,
  positionGroupOf,
  type NationCode,
  type PlayingTimeCategory,
  type PositionGroup,
} from '@thoross/fm-squad-planner-shared/catalogue'
import { squadOf, type PlayerWithPositions } from '#lib/players/squad.ts'
import { averageAbility, type AbilityAverages } from '#lib/ratings/average.ts'

/** What a statistic is built from: a club's players, and the groups its active formation uses. */
export interface SquadSlice {
  readonly players: readonly PlayerWithPositions[]
  readonly formation_groups: readonly PositionGroup[]
}

export type Split = { first_team: number; youth: number }

export type SquadStats = {
  headcount: {
    /** Owned and on loan. */
    total: number
    first_team: number
    youth: number
    /** Included in `total`. */
    on_loan: number
    /** Excluded from every other figure. */
    loaned_out: number
  }
  ability: AbilityAverages
  age: {
    /** Over the known ages, youth included; unrounded. */
    average: number | null
    unknown_age: number
    profile: { age: number; first_team: number; youth: number }[]
  }
  nationalities: {
    entries: { code: NationCode; count: number }[]
    unknown_nationality: number
  }
  playing_time: {
    /** In FM's order, zeros included. */
    entries: { category: PlayingTimeCategory; count: number }[]
    unset: number
  }
  coverage: {
    group: PositionGroup
    covering: Split
    /** Best position in the group, whether or not their positions include it. */
    natural: Split
    /** Covering the group, best position elsewhere. */
    cover_only: Split
    in_active_formation: boolean
  }[]
}

/**
 * The club's players and its active formation's position groups, in
 * catalogue order. A club with no active formation uses none.
 */
export function squadSlice(save: SaveBundle, club_id: string): SquadSlice {
  const formationId = save.clubs.find((c) => c.id === club_id)?.active_formation_id
  const used = new Set(
    save.formation_positions
      .filter((fp) => fp.formation_id === formationId)
      .map((fp) => fp.position_group),
  )
  return {
    players: squadOf(save, club_id),
    formation_groups: POSITION_GROUPS.filter((group) => used.has(group)),
  }
}

export function squadStats(slice: SquadSlice): SquadStats {
  const squad = slice.players.filter(({ player }) => player.ownership !== 'loaned_out')
  const players = squad.map(({ player }) => player)

  return {
    headcount: {
      total: players.length,
      ...split(players),
      on_loan: players.filter((p) => p.ownership === 'on_loan').length,
      loaned_out: slice.players.length - squad.length,
    },
    ability: averageAbility(players),
    age: ageOf(players),
    nationalities: nationalitiesOf(players),
    playing_time: {
      entries: PLAYING_TIME_CATEGORIES.map((category) => ({
        category,
        count: players.filter((p) => p.playing_time === category).length,
      })),
      unset: players.filter((p) => p.playing_time === null).length,
    },
    coverage: coverageOf(squad, new Set(slice.formation_groups)),
  }
}

type Player = PlayerWithPositions['player']

const isYouth = (player: Player) => player.current_ability_scale === 'youth'

function split(players: readonly Player[]): Split {
  const youth = players.filter(isYouth).length
  return { first_team: players.length - youth, youth }
}

function ageOf(players: readonly Player[]): SquadStats['age'] {
  const known = players.filter((p): p is Player & { age: number } => p.age !== null)
  if (known.length === 0) {
    return { average: null, unknown_age: players.length, profile: [] }
  }
  const ages = known.map((p) => p.age)
  const youngest = Math.min(...ages)
  const profile = Array.from({ length: Math.max(...ages) - youngest + 1 }, (_, i) => {
    const age = youngest + i
    return { age, ...split(known.filter((p) => p.age === age)) }
  })
  return {
    average: ages.reduce((sum, age) => sum + age, 0) / known.length,
    unknown_age: players.length - known.length,
    profile,
  }
}

function nationalitiesOf(players: readonly Player[]): SquadStats['nationalities'] {
  const counts = new Map<NationCode, number>()
  for (const { nationality } of players) {
    if (nationality !== null) {
      const code = nationality as NationCode
      counts.set(code, (counts.get(code) ?? 0) + 1)
    }
  }
  // The package validated each code on the way in, so every one has a name.
  const name = (code: NationCode) => nationOf(code)!.name
  const entries = [...counts]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || name(a.code).localeCompare(name(b.code)))
  return {
    entries,
    unknown_nationality: players.length - entries.reduce((sum, e) => sum + e.count, 0),
  }
}

function coverageOf(
  squad: readonly PlayerWithPositions[],
  used: ReadonlySet<PositionGroup>,
): SquadStats['coverage'] {
  return POSITION_GROUPS.map((group) => {
    const covers = ({ positions }: PlayerWithPositions) =>
      positions.some((code) => positionGroupOf(code) === group)
    const natural = ({ player }: PlayerWithPositions) =>
      positionGroupOf(player.best_position ?? '') === group
    const of = (test: (row: PlayerWithPositions) => boolean) =>
      split(squad.filter(test).map(({ player }) => player))
    return {
      group,
      covering: of(covers),
      natural: of(natural),
      cover_only: of((row) => covers(row) && !natural(row)),
      in_active_formation: used.has(group),
    }
  })
}
