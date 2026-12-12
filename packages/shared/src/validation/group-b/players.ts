import type { SaveBundle } from '../../entities.js'
import { rejection, type Rejection } from '../../rejection.js'

export const hasValidClubPlayers =
  (bundle: SaveBundle, clubIds: Set<string>) =>
  (found: Rejection[]): Rejection[] => {
    // --- players belong to a club in the save -------------------------------
    for (const [index, player] of bundle.players.entries()) {
      if (!clubIds.has(player.club_id)) {
        found.push(
          rejection(
            { entity: 'player', id: player.id, label: player.name, index },
            'missing_parent',
            'This player names a club that is not in the save.',
            ['club_id'],
          ),
        )
      }
    }
    return found
  }
