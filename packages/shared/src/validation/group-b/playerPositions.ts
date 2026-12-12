import type { SaveBundle } from '../../entities.js'
import { rejection, type Rejection } from '../../rejection.js'

export const hasValidPlayerPositions =
  (bundle: SaveBundle, playerClub: any) => (found: Rejection[]) => {
    // --- a player's position set travels with the player --------------------
    for (const [index, position] of bundle.player_positions.entries()) {
      if (!playerClub.has(position.player_id)) {
        found.push(
          rejection(
            { entity: 'player_position', id: null, label: position.slot_code, index },
            'missing_parent',
            'This position names a player who is not in the save.',
            ['player_id'],
          ),
        )
      }
    }

    return found
  }
