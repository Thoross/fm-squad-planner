import { isInPossessionRole, isOutOfPossessionRole } from '../../catalogue/index.js'
import type { SaveBundle } from '../../entities.js'
import { rejection, type Rejection } from '../../rejection.js'

export const hasValidFormations =
  (bundle: SaveBundle, clubIds: Set<string>) => (found: Rejection[]) => {
    // --- formations and their positions -------------------------------------
    for (const [index, formation] of bundle.formations.entries()) {
      if (!clubIds.has(formation.club_id)) {
        found.push(
          rejection(
            { entity: 'formation', id: formation.id, label: formation.name, index },
            'missing_parent',
            'This formation names a club that is not in the save.',
            ['club_id'],
          ),
        )
      }
    }
    return found
  }

export const hasValidFormationSlots =
  (bundle: SaveBundle, formationClub: Map<string, string>) => (found: Rejection[]) => {
    const slotCodesPerFormation = new Map<string, Set<string>>()
    for (const [index, position] of bundle.formation_positions.entries()) {
      const context = {
        entity: 'formation_position' as const,
        id: position.id,
        label: position.slot_code,
        index,
      }

      if (!formationClub.has(position.formation_id)) {
        found.push(
          rejection(
            context,
            'missing_parent',
            'This position names a formation that is not in the save.',
            ['formation_id'],
          ),
        )
      }

      // Roles are constrained to those valid for the position's group, and a
      // role's identity is (position group, name) — the same name under
      // another group is a different role.
      if (
        position.in_possession_role !== null &&
        !isInPossessionRole(position.position_group, position.in_possession_role)
      ) {
        found.push(
          rejection(
            context,
            'role_not_valid_for_position',
            `${position.in_possession_role} is not an in-possession role for ${position.position_group}.`,
            ['in_possession_role'],
          ),
        )
      }
      if (
        position.out_of_possession_role !== null &&
        !isOutOfPossessionRole(position.position_group, position.out_of_possession_role)
      ) {
        found.push(
          rejection(
            context,
            'role_not_valid_for_position',
            `${position.out_of_possession_role} is not an out-of-possession role for ${position.position_group}.`,
            ['out_of_possession_role'],
          ),
        )
      }

      // `unique (formation_id, slot_code)` — each slot code once per formation.
      const seen = slotCodesPerFormation.get(position.formation_id) ?? new Set<string>()
      if (seen.has(position.slot_code)) {
        found.push(
          rejection(
            context,
            'duplicate',
            `${position.slot_code} appears twice in this formation.`,
            ['slot_code'],
          ),
        )
      }
      seen.add(position.slot_code)
      slotCodesPerFormation.set(position.formation_id, seen)
    }
    return found
  }

/** How many positions every formation has: FM never fields a tactic of any other size. */
export const FORMATION_SIZE = 11

export const hasValidSizedFormations = (bundle: SaveBundle) => (found: Rejection[]) => {
  // A formation is exactly eleven positions, one of them the keeper (client
  // ADR 0019 §5). Judged on the end state, so a shape change made as one
  // batch — some positions deleted, others created — passes, while no batch
  // may leave ten or twelve. Two keepers is already a duplicate slot code
  // (`unique (formation_id, slot_code)`), so only "no GK" needs a check. The
  // formation's name rides in the label, so the message says only the count.
  const positionsPerFormation = new Map<string, { count: number; keeper: boolean }>()
  for (const position of bundle.formation_positions) {
    const tally = positionsPerFormation.get(position.formation_id) ?? { count: 0, keeper: false }
    tally.count += 1
    if (position.slot_code === 'GK') tally.keeper = true
    positionsPerFormation.set(position.formation_id, tally)
  }
  for (const [index, formation] of bundle.formations.entries()) {
    const { count, keeper } = positionsPerFormation.get(formation.id) ?? {
      count: 0,
      keeper: false,
    }
    if (count === FORMATION_SIZE && keeper) continue
    const counted =
      count === FORMATION_SIZE
        ? 'This formation has eleven positions but no goalkeeper.'
        : `This formation has ${count} ${count === 1 ? 'position' : 'positions'}.`
    found.push(
      rejection(
        { entity: 'formation', id: formation.id, label: formation.name, index },
        'formation_size',
        `${counted} A formation needs exactly eleven positions, one of them the goalkeeper.`,
      ),
    )
  }
  return found
}
