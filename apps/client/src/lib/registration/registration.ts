// The registration counter (ADR 0021): a club's players measured against one
// season's limits. Pure: no Svelte, no storage. The active save holds it as a
// `$derived` over the active club and the active season (ADR 0021 §3); the UI
// only renders it.
import type { Player, Season } from '@thoross/fm-squad-planner-shared'

export type PlayerId = Player['id']

/**
 * `unset` has no limit, so nothing is judged. `at` is exactly at a maximum.
 * `over` and `under` break the limit. `maybe` keeps it on the known count but
 * would break it if every unknown counted (ADR 0021 §3).
 */
export type LimitStatus = 'unset' | 'ok' | 'at' | 'over' | 'under' | 'maybe'

export interface LimitCount {
  readonly limit: number | null
  /** The players known to count. */
  readonly count: number
  /** The players who may count. Only the foreign limit has any. */
  readonly unknown: number
  readonly status: LimitStatus
}

/** Why a player is outside the registered squad, one per toggle that is off. */
export type ExemptReason = 'u21' | 'u18' | 'youth_contract' | 'amateur_contract' | 'loaned_out'

export interface Exemption {
  readonly player_id: PlayerId
  /** Every reason that applies, in the order of `EXEMPT_REASONS`. */
  readonly reasons: readonly ExemptReason[]
}

export interface Registration {
  readonly squad: LimitCount
  readonly foreign: LimitCount
  readonly homegrown_club: LimitCount
  readonly homegrown_nation: LimitCount
  readonly loaned_in: LimitCount
  readonly loaned_out: LimitCount
  /** The registered squad, in the order the players were given. */
  readonly registered: readonly PlayerId[]
  readonly exempt: readonly Exemption[]
  /** Registered only because an age toggle is off and the age is unknown. */
  readonly unknown_age_counted: readonly PlayerId[]
}

/** Each reason and the season toggle that, switched off, gives it. */
export const EXEMPT_REASONS = [
  ['u21', 'counts_u21'],
  ['u18', 'counts_u18'],
  ['youth_contract', 'counts_youth_contract'],
  ['amateur_contract', 'counts_amateur_contract'],
  ['loaned_out', 'counts_loaned_out'],
] as const satisfies readonly (readonly [ExemptReason, keyof Season])[]

function applies(reason: ExemptReason, player: Player): boolean {
  switch (reason) {
    case 'u21':
      return player.age !== null && player.age < 21
    case 'u18':
      return player.age !== null && player.age < 18
    case 'youth_contract':
      return player.contract_type === 'youth'
    case 'amateur_contract':
      return player.contract_type === 'amateur'
    case 'loaned_out':
      return player.ownership === 'loaned_out'
  }
}

function maximum(limit: number | null, count: number, unknown = 0): LimitCount {
  let status: LimitStatus
  if (limit === null) {
    status = 'unset'
  } else if (count > limit) {
    status = 'over'
  } else if (count + unknown > limit) {
    status = 'maybe'
  } else {
    status = count === limit ? 'at' : 'ok'
  }
  return { limit, count, unknown, status }
}

function minimum(limit: number | null, count: number): LimitCount {
  const status: LimitStatus = limit === null ? 'unset' : count < limit ? 'under' : 'ok'
  return { limit, count, unknown: 0, status }
}

/** `players` measured against `season`'s limits and toggles (ADR 0021 §2). */
export function registration(players: readonly Player[], season: Season): Registration {
  const registered: Player[] = []
  const exempt: Exemption[] = []
  const unknownAge: PlayerId[] = []
  const ageCounts = season.counts_u21 && season.counts_u18

  for (const player of players) {
    const reasons = EXEMPT_REASONS.filter(
      ([reason, toggle]) => !season[toggle] && applies(reason, player),
    ).map(([reason]) => reason)
    if (reasons.length > 0) {
      exempt.push({ player_id: player.id, reasons })
      continue
    }
    registered.push(player)
    // The exemption can't be shown, so the player stays counted (ADR 0021 §2.5).
    if (!ageCounts && player.age === null) {
      unknownAge.push(player.id)
    }
  }

  const count = (from: readonly Player[], test: (player: Player) => boolean) =>
    from.filter(test).length
  const clubTrained = count(registered, (p) => p.homegrown_status === 'trained_at_club')

  return {
    squad: maximum(season.squad_max, registered.length),
    foreign: maximum(
      season.foreign_player_max,
      count(registered, (p) => p.counts_as_foreign === true),
      count(registered, (p) => p.counts_as_foreign === null),
    ),
    homegrown_club: minimum(season.homegrown_club_min, clubTrained),
    homegrown_nation: minimum(
      season.homegrown_nation_min,
      clubTrained + count(registered, (p) => p.homegrown_status === 'trained_in_country'),
    ),
    // The loan caps sit outside the toggles (ADR 0021 §2.4).
    loaned_in: maximum(
      season.loaned_in_max,
      count(players, (p) => p.ownership === 'on_loan'),
    ),
    loaned_out: maximum(
      season.loaned_out_max,
      count(players, (p) => p.ownership === 'loaned_out'),
    ),
    registered: registered.map((player) => player.id),
    exempt,
    unknown_age_counted: unknownAge,
  }
}
