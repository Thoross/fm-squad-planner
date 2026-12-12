// What the depth chart's two pickers offer, and how its cells and squad rows
// are named (ADR 0007 §§1, 4, 5). Pickers rank and never filter: FM lets anyone
// play anywhere, so natural and unassigned come first, natural and elsewhere
// next, then everyone else, marked out of position.
import type { CurrentAbilityScale, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { baseOf } from '@thoross/fm-squad-planner-shared/catalogue'
import type { SelectOption } from '@thoross/fm-squad-planner-design-system'
import { starFigure } from '@thoross/fm-squad-planner-design-system/values'
import { positionsOf } from '#lib/formations/edits.ts'
import { squadOf } from '#lib/players/squad.ts'
import { chartOf } from './operations.ts'
import { inPosition } from './place.ts'

/** Does a player whose positions are `positions` play `slotCode` naturally? A side slot counts as its base. */
export const isNatural = (positions: readonly string[], slotCode: string): boolean =>
  positions.some((code) => baseOf(code) === baseOf(slotCode))

/** Where a player sits in a formation, in chart order: `['DCL #2', 'ST #1']`. */
export function seatsOf(save: SaveBundle, formationId: string, playerId: string): string[] {
  const chart = chartOf(save, formationId)
  return positionsOf(save, formationId).flatMap((position) =>
    inPosition(chart, position.id)
      .filter((slot) => slot.player_id === playerId)
      .map((slot) => `${position.slot_code} #${slot.rank}`),
  )
}

const where = (seats: readonly string[]) => (seats.length === 0 ? 'unassigned' : seats.join(', '))

/**
 * *Who plays DC #2?*: the squad, ranked natural and unassigned, natural and
 * elsewhere, then everyone else, each saying where they sit.
 */
export function playerOptions(
  save: SaveBundle,
  formationId: string,
  positionId: string,
): SelectOption[] {
  const code = save.formation_positions.find((fp) => fp.id === positionId)!.slot_code
  const club = save.formations.find((f) => f.id === formationId)!.club_id
  const ranked = squadOf(save, club).map(({ player, positions }) => {
    const seats = seatsOf(save, formationId, player.id)
    const natural = isNatural(positions, code)
    const tier = natural ? (seats.length === 0 ? 0 : 1) : 2
    const detail = natural ? where(seats) : `out of position · ${where(seats)}`
    return { tier, option: { key: player.id, label: player.name, detail } }
  })
  return ranked.sort((a, b) => a.tier - b.tier).map((r) => r.option)
}

/**
 * *Place <name> at…*: every slot in the formation a placement can land on,
 * natural positions first, each saying what choosing it would do. Ranks past
 * the first empty one would land there anyway, so they are not offered.
 */
export function slotOptions(
  save: SaveBundle,
  formationId: string,
  playerId: string,
): SelectOption[] {
  const chart = chartOf(save, formationId)
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  const positions = save.player_positions
    .filter((row) => row.player_id === playerId)
    .map((row) => row.slot_code)
  const ranked = positionsOf(save, formationId).flatMap((position) => {
    const filled = inPosition(chart, position.id)
    const mine = filled.find((slot) => slot.player_id === playerId)
    const natural = isNatural(positions, position.slot_code)
    const last = mine === undefined ? Math.min(filled.length + 1, position.depth) : filled.length
    return Array.from({ length: last }, (_, index) => {
      const rank = index + 1
      const occupant = filled[index]
      let does: string
      if (mine !== undefined) {
        does = mine.rank === rank ? 'already here' : `moves them from #${mine.rank}`
      } else if (occupant === undefined) {
        does = 'empty'
      } else {
        const full = filled.length >= position.depth
        does = `inserts before ${names.get(occupant.player_id)}`
        if (full) {
          does += `; ${names.get(filled.at(-1)!.player_id)} falls off`
        }
      }
      return {
        natural,
        option: {
          key: `${position.id}#${rank}`,
          label: `${position.slot_code} #${rank}`,
          detail: natural ? does : `out of position · ${does}`,
        },
      }
    })
  })
  return ranked.sort((a, b) => Number(b.natural) - Number(a.natural)).map((r) => r.option)
}

/** A slot picker key back to its position and rank. */
export function slotOf(key: string): { positionId: string; rank: number } {
  const at = key.lastIndexOf('#')
  return { positionId: key.slice(0, at), rank: Number(key.slice(at + 1)) }
}

/** `4 first team`, `3.5 youth`: current ability as a cell reads it out. */
export const abilitySpoken = (stars: number, scale: CurrentAbilityScale): string =>
  `${starFigure(stars)} ${scale === 'youth' ? 'youth' : 'first team'}`

/** A squad row's accessible name: `Jakub Kiwior, DCL #2`, or `…, unassigned` (§4). */
export const squadRowName = (name: string, seats: readonly string[]): string =>
  `${name}, ${where(seats)}`
