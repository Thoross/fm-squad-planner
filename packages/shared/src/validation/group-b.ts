/**
 * **Group B — one save is enough.**
 *
 * The cross-entity invariants. The non-obvious half of client ADR 0001: these
 * *look* like server work and are not, because a local user holds a complete
 * save in the browser and can therefore apply every one of them. Local mode is
 * not a degraded validator.
 *
 * The rules, each with the DDL constraint it reports for:
 *
 * - a depth slot pointing at a player who is in the club
 *   — `foreign key (player_id, club_id) references players (id, club_id)`
 * - a formation position using roles valid for its position group
 *   — `foreign key (position_group, role) references …_roles (position_group, name)`
 * - a signed target pointing at a real player record
 *   — `foreign key (signed_player_id, club_id) references players (id, club_id)`
 * - a player never holding two ranks within one formation position
 *   — `unique (formation_position_id, player_id)`, and `unique (…, rank)`
 * - a formation position's filled ranks running 1..n with no gaps
 *   — no DDL constraint can say this; the package is its only home
 *   (client ADR 0007)
 * - a formation having exactly eleven positions, one of them `GK`
 *   — no DDL constraint can say this either (client ADR 0019 §5)
 * - seasons within one club not overlapping
 *   — the `exclude using gist` constraint
 * - the active club, season and formation pointers staying inside their parent
 *   — the composite foreign keys on those three columns
 *
 * Group C — ownership of a save, the per-user storage cap, uniqueness across a
 * user's saves, rate limits — is **not** here and never will be: it needs a
 * session, so it lives in the API's authorisation layer.
 */
import { type SaveBundle } from '../entities.js'
import { type Rejection, type RejectionContext } from '../rejection.js'
import { pipe } from '../utils.js'
import { hasValidClub } from './group-b/club.js'
import { hasValidDepthRanks, hasValidDepthSlots } from './group-b/depthSlots.js'
import {
  hasValidFormations,
  hasValidFormationSlots,
  hasValidSizedFormations,
} from './group-b/formations.js'
import { hasValidPlayerPositions } from './group-b/playerPositions.js'
import { hasValidClubPlayers } from './group-b/players.js'
import { hasValidPointers } from './group-b/pointers.js'
import { hasValidSeasons } from './group-b/seasons.js'
import {
  hasValidTransferPlansPerSeason,
  hasValidTransferPurchasePlans,
  hasValidTransferSalesPlans,
} from './group-b/transferPlans.js'

/** The size a formation must be: part of the package's API since 0.1. */
export { FORMATION_SIZE } from './group-b/formations.js'

/**
 * Check every Group B invariant against a whole save.
 *
 * Takes a bundle whose records have already passed Group A, and reports what
 * no single record could reveal. Returns an empty list when the save is sound.
 */
export const validateSaveBundle = (bundle: SaveBundle): readonly Rejection[] => {
  const found: Rejection[] = []

  const clubIds = new Set(bundle.clubs.map((club) => club.id))
  const playerClub = new Map(bundle.players.map((player) => [player.id, player.club_id]))
  const playerName = new Map(bundle.players.map((player) => [player.id, player.name]))
  const formationClub = new Map(
    bundle.formations.map((formation) => [formation.id, formation.club_id]),
  )
  const seasonClub = new Map(bundle.seasons.map((season) => [season.id, season.club_id]))
  const positionById = new Map(
    bundle.formation_positions.map((position) => [position.id, position]),
  )
  const ranksPerPosition = new Map<string, Map<number, RejectionContext>>()

  pipe(
    hasValidClub(bundle),
    hasValidSeasons(bundle, clubIds),
    hasValidClubPlayers(bundle, clubIds),
    hasValidPlayerPositions(bundle, playerClub),
    hasValidFormations(bundle, clubIds),
    hasValidFormationSlots(bundle, formationClub),
    hasValidSizedFormations(bundle),
    hasValidDepthSlots({
      bundle,
      playerClub,
      formationClub,
      positionById,
      playerName,
      ranksPerPosition,
    }),
    hasValidDepthRanks(ranksPerPosition),
    hasValidTransferPlansPerSeason(bundle, seasonClub),
    hasValidTransferSalesPlans(bundle, playerName, playerClub),
    hasValidTransferPurchasePlans(bundle, playerName),
    hasValidPointers(bundle, clubIds, seasonClub, formationClub),
  )(found)

  return found
}
