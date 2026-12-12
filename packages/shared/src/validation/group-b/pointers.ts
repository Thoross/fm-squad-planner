import type { SaveBundle } from '../../entities.js'
import { rejection, type Rejection } from '../../rejection.js'

export const hasValidPointers =
  (
    bundle: SaveBundle,
    clubIds: Set<string>,
    seasonClub: Map<string, string>,
    formationClub: Map<string, string>,
  ) =>
  (found: Rejection[]) => {
    // --- the three active pointers stay inside their parent ------------------
    if (bundle.save.active_club_id !== null && !clubIds.has(bundle.save.active_club_id)) {
      found.push(
        rejection(
          { entity: 'save', id: bundle.save.id, label: bundle.save.manager_name, index: null },
          'dangling_pointer',
          'The active club is not a club in this save.',
          ['active_club_id'],
        ),
      )
    }
    for (const [index, club] of bundle.clubs.entries()) {
      const context = { entity: 'club' as const, id: club.id, label: club.name, index }
      if (club.active_season_id !== null && seasonClub.get(club.active_season_id) !== club.id) {
        found.push(
          rejection(
            context,
            'dangling_pointer',
            "The active season is not one of this club's seasons.",
            ['active_season_id'],
          ),
        )
      }
      if (
        club.active_formation_id !== null &&
        formationClub.get(club.active_formation_id) !== club.id
      ) {
        found.push(
          rejection(
            context,
            'dangling_pointer',
            "The active formation is not one of this club's formations.",
            ['active_formation_id'],
          ),
        )
      }
    }
    return found
  }
