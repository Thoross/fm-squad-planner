// A season's transfer plan as the planner edits it (ADR 0023): the user
// actions over its sell list and buy list, the order both lists show, and how
// a signed target reads. Pure, so the screen and the squad's Sell toggle share
// one set of edits.
import {
  PRIORITIES,
  type Player,
  type Priority,
  type SaveBundle,
  type TransferPlan,
  type TransferPlanSale,
  type TransferPlanTarget,
} from '@thoross/fm-squad-planner-shared'
import { isInPossessionRole } from '@thoross/fm-squad-planner-shared/catalogue'
import type { Edit } from '#lib/save/write-queue.ts'

const PRIORITY_LABELS: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' }

/** The package's priorities, in its order, for the one select. */
export const PRIORITY_OPTIONS: readonly { readonly key: Priority; readonly label: string }[] =
  PRIORITIES.map((key) => ({ key, label: PRIORITY_LABELS[key] }))

/** The season's plan, or `null` until one is asked for. */
export function planOf(save: SaveBundle, seasonId: string): TransferPlan | null {
  return save.transfer_plans.find((plan) => plan.season_id === seasonId) ?? null
}

/** Start an empty plan for the season (ADR 0023 §8). */
export function startPlan(seasonId: string, planId: string = crypto.randomUUID()): Edit[] {
  return [
    {
      op: 'create',
      entity: 'transfer_plan',
      row: { id: planId, season_id: seasonId, notes: null },
    },
  ]
}

/** Put a player on the sell list at `medium` (ADR 0023 §2). */
export function addSale(planId: string, playerId: string): Edit[] {
  return [
    {
      op: 'create',
      entity: 'transfer_plan_sale',
      row: {
        id: crypto.randomUUID(),
        plan_id: planId,
        player_id: playerId,
        priority: 'medium',
        notes: null,
      },
    },
  ]
}

/** The player's sale on the season's plan, if they are on its sell list. */
export function saleOf(
  save: SaveBundle,
  seasonId: string,
  playerId: string,
): TransferPlanSale | null {
  const plan = planOf(save, seasonId)
  return (
    save.transfer_plan_sales.find((s) => s.plan_id === plan?.id && s.player_id === playerId) ?? null
  )
}

/**
 * The squad's Sell toggle (ADR 0023 §2): off, it adds a sale, starting the
 * season's plan in the same action if it has none; on, it removes the sale.
 */
export function toggleSell(save: SaveBundle, seasonId: string, playerId: string): Edit[] {
  const sale = saleOf(save, seasonId, playerId)
  if (sale !== null) {
    return removeEntry('transfer_plan_sale', sale.id)
  }
  const plan = planOf(save, seasonId)
  if (plan !== null) {
    return addSale(plan.id, playerId)
  }
  const planId = crypto.randomUUID()
  return [...startPlan(seasonId, planId), ...addSale(planId, playerId)]
}

/** The × on a row: no confirm, a signed target included (ADR 0023 §6). */
export function removeEntry(
  entity: 'transfer_plan_sale' | 'transfer_plan_target',
  id: string,
): Edit[] {
  return [{ op: 'delete', entity, id }]
}

/** What the buy table's blank row holds. */
export interface TargetDraft {
  readonly name: string
  readonly position_group: string | null
  readonly in_possession_role: string | null
}

/** Free text as stored: blank is `null`, so "nothing" has one spelling. */
export const textOrNull = (text: string): string | null => (text.trim() === '' ? null : text)

/**
 * Add a target at `medium` from the blank row, or `null` while it has neither
 * a name nor a group (ADR 0023 §§3, 6).
 */
export function addTarget(planId: string, draft: TargetDraft): Edit[] | null {
  const name = draft.name.trim() === '' ? null : draft.name.trim()
  if (name === null && draft.position_group === null) {
    return null
  }
  return [
    {
      op: 'create',
      entity: 'transfer_plan_target',
      row: {
        id: crypto.randomUUID(),
        plan_id: planId,
        name,
        position_group: draft.position_group,
        in_possession_role: setTargetGroup(draft, draft.position_group).in_possession_role,
        priority: 'medium',
        notes: null,
        signed_at: null,
        signed_player_id: null,
      },
    },
  ]
}

/**
 * A group set or cleared on a target, or the blank row: a role the new group
 * does not have is cleared with it (ADR 0023 §4).
 */
export function setTargetGroup<
  T extends Pick<TargetDraft, 'position_group' | 'in_possession_role'>,
>(target: T, group: string | null): T {
  const role = target.in_possession_role
  const kept = group !== null && role !== null && isInPossessionRole(group, role) ? role : null
  return { ...target, position_group: group, in_possession_role: kept }
}

/**
 * Both lists' order (ADR 0023 §5): by priority, then by when the entry was
 * added. A row not stored yet has no `created_at` and is the newest; the sort
 * is stable, so new rows keep the order they were made in.
 */
export function byPriority<
  T extends { readonly priority: Priority; readonly created_at?: string | undefined },
>(entries: readonly T[]): T[] {
  return [...entries].sort(
    (a, b) =>
      PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
      (a.created_at ?? '￿').localeCompare(b.created_at ?? '￿'),
  )
}

/** A stored date as the planner shows it: `14/8/2027`. */
export function dayText(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return `${day}/${month}/${year}`
}

/**
 * A signed row's line (ADR 0023 §7): the date, then the player it produced,
 * whom the screen links, or *player since deleted* once they are gone.
 */
export function signedText(
  target: TransferPlanTarget,
  players: readonly Player[],
): { readonly text: string; readonly player: Player | null } {
  const lead = `✓ Signed ${dayText(target.signed_at!)} — `
  const player = players.find((p) => p.id === target.signed_player_id) ?? null
  return player === null ? { text: `${lead}player since deleted`, player } : { text: lead, player }
}
