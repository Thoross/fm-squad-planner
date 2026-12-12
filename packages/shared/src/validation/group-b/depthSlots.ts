import type { SaveBundle } from '../../entities.js'
import { rejection, type Rejection, type RejectionContext } from '../../rejection.js'

export const hasValidDepthSlots =
  ({
    bundle,
    playerClub,
    formationClub,
    playerName,
    positionById,
    ranksPerPosition,
  }: {
    bundle: SaveBundle
    playerClub: Map<string, string>
    formationClub: Map<string, string>
    playerName: Map<string, string>
    positionById: Map<string, SaveBundle['formation_positions'][number]>
    ranksPerPosition: Map<string, Map<number, RejectionContext>>
  }) =>
  (found: Rejection[]) => {
    // --- depth slots: the heart of Group B ----------------------------------
    const playersPerPosition = new Map<string, Set<string>>()
    for (const [index, slot] of bundle.depth_slots.entries()) {
      const label = playerName.get(slot.player_id) ?? null
      const context = { entity: 'depth_slot' as const, id: slot.id, label, index }
      const position = positionById.get(slot.formation_position_id)

      if (position === undefined) {
        found.push(
          rejection(
            context,
            'missing_parent',
            'This slot names a formation position that is not in the save.',
            ['formation_position_id'],
          ),
        )
      }

      const slotPlayerClub = playerClub.get(slot.player_id)
      if (slotPlayerClub === undefined) {
        found.push(
          rejection(context, 'missing_parent', 'This slot names a player who is not in the save.', [
            'player_id',
          ]),
        )
      } else if (position !== undefined) {
        const positionClub = formationClub.get(position.formation_id)
        if (positionClub !== undefined && positionClub !== slotPlayerClub) {
          found.push(
            rejection(
              context,
              'wrong_club',
              'A depth slot cannot hold a player from another club.',
              ['player_id'],
            ),
          )
        }
      }

      // `unique (formation_position_id, player_id)` — "may not appear twice
      // within one position". Occupying slots at several positions within one
      // formation stays legal precisely because this is scoped to the position.
      const players = playersPerPosition.get(slot.formation_position_id) ?? new Set<string>()
      if (players.has(slot.player_id)) {
        found.push(
          rejection(
            context,
            'duplicate',
            'This player already holds a rank at this position; a player may not appear twice within one position.',
            ['player_id'],
          ),
        )
      }
      players.add(slot.player_id)
      playersPerPosition.set(slot.formation_position_id, players)

      // `unique (formation_position_id, rank)` — one player per depth rank.
      const ranks = ranksPerPosition.get(slot.formation_position_id) ?? new Map()
      if (ranks.has(slot.rank)) {
        found.push(
          rejection(context, 'duplicate', `Rank ${slot.rank} at this position is already taken.`, [
            'rank',
          ]),
        )
      } else {
        ranks.set(slot.rank, context)
      }
      ranksPerPosition.set(slot.formation_position_id, ranks)

      // The configured depth says how many slots the UI draws.
      if (position !== undefined && slot.rank > position.depth) {
        found.push(
          rejection(
            context,
            'duplicate',
            `Rank ${slot.rank} is beyond the ${position.depth} slots configured for this position.`,
            ['rank'],
          ),
        )
      }
    }
    return found
  }

export const hasValidDepthRanks =
  (ranksPerPosition: Map<string, Map<number, RejectionContext>>) => (found: Rejection[]) => {
    // Ranks have no gaps (client ADR 0007): within one formation position the
    // filled ranks are exactly 1..n. A drop inserts and a removal closes up, so
    // a gapped chart is a bug in whatever wrote it — refused, never rendered.
    // Reported once per position, on the slot sitting past the first gap.
    for (const ranks of ranksPerPosition.values()) {
      let expected = 1
      while (ranks.has(expected)) expected += 1
      const beyond = [...ranks].filter(([rank]) => rank > expected).sort(([a], [b]) => a - b)[0]
      if (beyond === undefined) continue
      const [rank, context] = beyond
      found.push(
        rejection(
          context,
          'rank_gap',
          `Rank ${expected} at this position is empty but rank ${rank} is filled. Ranks run from 1 with no gaps.`,
          ['rank'],
        ),
      )
    }

    return found
  }
