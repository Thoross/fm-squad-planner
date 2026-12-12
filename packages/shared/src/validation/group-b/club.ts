import type { SaveBundle } from '../../entities.js'
import { rejection, type Rejection } from '../../rejection.js'

export const hasValidClub =
  (bundle: SaveBundle) =>
  (found: Rejection[]): Rejection[] => {
    // --- clubs belong to the save ------------------------------------------
    for (const [index, club] of bundle.clubs.entries()) {
      if (club.save_id !== bundle.save.id) {
        found.push(
          rejection(
            { entity: 'club', id: club.id, label: club.name, index },
            'missing_parent',
            'This club belongs to a different save.',
            ['save_id'],
          ),
        )
      }
    }
    return found
  }
