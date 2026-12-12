import type { SaveBundle } from '../../entities.js'
import { rejection, type Rejection } from '../../rejection.js'

const overlaps = (
  a: { start_date: string; end_date: string },
  b: { start_date: string; end_date: string },
): boolean => {
  // Inclusive on both ends, matching `daterange(start_date, end_date, '[]')`.
  return a.start_date <= b.end_date && b.start_date <= a.end_date
}

export const hasValidSeasons =
  (bundle: SaveBundle, clubIds: Set<string>) =>
  (found: Rejection[]): Rejection[] => {
    // --- seasons: a real club, and no overlap within one club ---------------
    for (const [index, season] of bundle.seasons.entries()) {
      const context = { entity: 'season' as const, id: season.id, label: season.label, index }
      if (!clubIds.has(season.club_id)) {
        found.push(
          rejection(
            context,
            'missing_parent',
            'This season names a club that is not in the save.',
            ['club_id'],
          ),
        )
      }
    }
    const seasonsByClub = new Map<string, typeof bundle.seasons>()
    for (const season of bundle.seasons) {
      seasonsByClub.set(season.club_id, [...(seasonsByClub.get(season.club_id) ?? []), season])
    }
    for (const seasons of seasonsByClub.values()) {
      for (const [i, a] of seasons.entries()) {
        for (let j = i + 1; j < seasons.length; j += 1) {
          const b = seasons[j]!
          if (overlaps(a, b)) {
            found.push(
              rejection(
                { entity: 'season', id: b.id, label: b.label, index: null },
                'duplicate',
                `${b.label} overlaps ${a.label} at the same club. Seasons at one club may not overlap.`,
                ['start_date'],
              ),
            )
          }
        }
      }
    }
    return found
  }
