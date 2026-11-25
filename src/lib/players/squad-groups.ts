// The squad screen's position bands: each player listed once, under the band
// of their best position (else their first), as the depth chart colours it.
import { positionGroupOf } from '@thoross/fm-squad-planner-shared/catalogue'
import { GROUP_STYLE, type Band } from '#lib/depth-chart/field.ts'
import type { SquadMember } from './squad.ts'

/** A band, or `none` for a player with no position to place them by. */
export type SquadBand = Band | 'none'

export const BAND_LABELS: Readonly<Record<SquadBand, string>> = {
  keeper: 'Goalkeepers',
  defence: 'Defenders',
  midfield: 'Midfielders',
  attack: 'Attackers',
  none: 'No position',
}

/** Keeper first, attack last, then anyone unplaced. */
export const SQUAD_BANDS = Object.keys(BAND_LABELS) as SquadBand[]

export function bandOf({ player, positions }: SquadMember): SquadBand {
  const group = positionGroupOf(player.best_position ?? positions[0] ?? '')
  return group === undefined ? 'none' : GROUP_STYLE[group].band
}

export interface BandGroup {
  readonly band: SquadBand
  readonly members: readonly SquadMember[]
}

/** `members` split by band in `SQUAD_BANDS` order, keeping their order; empty bands dropped. */
export function groupByBand(members: readonly SquadMember[]): BandGroup[] {
  return SQUAD_BANDS.map((band) => ({
    band,
    members: members.filter((member) => bandOf(member) === band),
  })).filter((group) => group.members.length > 0)
}
