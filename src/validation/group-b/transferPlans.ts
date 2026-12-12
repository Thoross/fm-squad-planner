import { isInPossessionRole } from '../../catalogue/index.js'
import { targetDisplay, type SaveBundle } from '../../entities.js'
import { rejection, type Rejection } from '../../rejection.js'

const getTransferPlanIds = (bundle: SaveBundle) => bundle.transfer_plans.map((plan) => plan.id)

export const hasValidTransferPlansPerSeason =
  (bundle: SaveBundle, seasonClub: Map<string, string>) => (found: Rejection[]) => {
    const plansBySeason = new Set<string>()
    for (const [index, plan] of bundle.transfer_plans.entries()) {
      const context = { entity: 'transfer_plan' as const, id: plan.id, label: null, index }
      if (!seasonClub.has(plan.season_id)) {
        found.push(
          rejection(
            context,
            'missing_parent',
            'This plan names a season that is not in the save.',
            ['season_id'],
          ),
        )
      }
      // `unique (season_id)` — one plan per season.
      if (plansBySeason.has(plan.season_id)) {
        found.push(
          rejection(context, 'duplicate', 'That season already has a transfer plan.', [
            'season_id',
          ]),
        )
      }
      plansBySeason.add(plan.season_id)
    }
    return found
  }

export const hasValidTransferSalesPlans =
  (bundle: SaveBundle, playerName: Map<string, string>, playerClub: Map<string, string>) =>
  (found: Rejection[]) => {
    const planIds = new Set(getTransferPlanIds(bundle))
    const salesPerPlan = new Map<string, Set<string>>()
    for (const [index, sale] of bundle.transfer_plan_sales.entries()) {
      const context = {
        entity: 'transfer_plan_sale' as const,
        id: sale.id,
        label: playerName.get(sale.player_id) ?? null,
        index,
      }
      if (!planIds.has(sale.plan_id)) {
        found.push(
          rejection(context, 'missing_parent', 'This entry names a plan that is not in the save.', [
            'plan_id',
          ]),
        )
      }
      if (!playerClub.has(sale.player_id)) {
        found.push(
          rejection(
            context,
            'missing_parent',
            'This entry names a player who is not in the save.',
            ['player_id'],
          ),
        )
      }
      const players = salesPerPlan.get(sale.plan_id) ?? new Set<string>()
      if (players.has(sale.player_id)) {
        found.push(
          rejection(context, 'duplicate', 'That player is already on this sell list.', [
            'player_id',
          ]),
        )
      }
      players.add(sale.player_id)
      salesPerPlan.set(sale.plan_id, players)
    }
    return found
  }

export const hasValidTransferPurchasePlans =
  (bundle: SaveBundle, playerClub: Map<string, string>) => (found: Rejection[]) => {
    const planIds = new Set(getTransferPlanIds(bundle))
    const signedPlayers = new Set<string>()
    for (const [index, target] of bundle.transfer_plan_targets.entries()) {
      const context = {
        entity: 'transfer_plan_target' as const,
        id: target.id,
        label: targetDisplay(target),
        index,
      }
      if (!planIds.has(target.plan_id)) {
        found.push(
          rejection(
            context,
            'missing_parent',
            'This target names a plan that is not in the save.',
            ['plan_id'],
          ),
        )
      }
      if (
        target.position_group !== null &&
        target.in_possession_role !== null &&
        !isInPossessionRole(target.position_group, target.in_possession_role)
      ) {
        found.push(
          rejection(
            context,
            'role_not_valid_for_position',
            `${target.in_possession_role} is not an in-possession role for ${target.position_group}.`,
            ['in_possession_role'],
          ),
        )
      }
      if (target.signed_player_id !== null) {
        // A signed target points at a real player record — while that record
        // exists. The link is `on delete set null`, and `signed_at` survives
        // it, which is what keeps the record of what actually happened.
        if (!playerClub.has(target.signed_player_id)) {
          found.push(
            rejection(
              context,
              'missing_parent',
              'This target is signed to a player who is not in the save.',
              ['signed_player_id'],
            ),
          )
        }
        // The partial unique index: one target per signed player.
        if (signedPlayers.has(target.signed_player_id)) {
          found.push(
            rejection(context, 'duplicate', 'Another target is already signed to that player.', [
              'signed_player_id',
            ]),
          )
        }
        signedPlayers.add(target.signed_player_id)
      }
    }
    return found
  }
