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
  type WagePeriod,
} from '@thoross/fm-squad-planner-shared'
import { isInPossessionRole, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { formatPositions } from '#lib/positions/notation.ts'
import type { Edit } from '#lib/save/write-queue.ts'
import { isOverBudget, wageText } from '#lib/wage-budget/wage-text.ts'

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
        expected_wage_amount: null,
        expected_wage_period: null,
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
 * A signed row's line (ADR 0023 §7, as amended): the date, which the screen
 * links to the player it produced, or *player since deleted* once they are gone.
 */
export function signedText(
  target: TransferPlanTarget,
  players: readonly Player[],
): { readonly text: string; readonly player: Player | null } {
  const text = `Signed ${dayText(target.signed_at!)}`
  const player = players.find((p) => p.id === target.signed_player_id) ?? null
  return { text: player === null ? `${text} · player since deleted` : text, player }
}

export interface Band<T> {
  readonly key: Priority
  readonly label: string
  readonly entries: readonly T[]
}

/** Entries already in `byPriority`'s order, under a band for each priority they use. */
export function bandsOf<T extends { readonly priority: Priority }>(
  entries: readonly T[],
): Band<T>[] {
  return PRIORITIES.map((key) => ({
    key,
    label: `${PRIORITY_LABELS[key]} priority`,
    entries: entries.filter((e) => e.priority === key),
  })).filter((band) => band.entries.length > 0)
}

/**
 * A target's expected wage as typed into its cell (client ADR 0030 §2): a whole
 * or decimal amount, with or without a currency symbol and thousands
 * separators, stored in `period`. Blank is no expectation; anything else that
 * is not such an amount is `null`, refused.
 */
export function expectedWageOf(
  text: string,
  period: WagePeriod,
): Pick<TransferPlanTarget, 'expected_wage_amount' | 'expected_wage_period'> | null {
  const bare = text.trim().replace(/^\p{Sc}\s*/u, '')
  if (bare === '') {
    return text.trim() === '' ? { expected_wage_amount: null, expected_wage_period: null } : null
  }
  // Whole thousands groups or none, and pence at most: 3,500 · 3500 · 12,500.50.
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/u.test(bare)) {
    return null
  }
  return { expected_wage_amount: Number(bare.replaceAll(',', '')), expected_wage_period: period }
}

/** A sold player's line under their name: `DM, M (C) · 33 yrs · £9,500 p/w`. */
export function saleDetail(
  player: Player,
  positions: readonly SlotCode[],
  currency: string,
): string {
  return [
    formatPositions(positions),
    player.age === null ? '' : `${player.age} yrs`,
    player.wage_amount === null || player.wage_period === null
      ? 'No wage'
      : wageText(player.wage_amount, player.wage_period, currency),
  ]
    .filter(Boolean)
    .join(' · ')
}

export interface PlanSummary {
  readonly label: string
  readonly toSell: number
  readonly toSign: number
  readonly signed: number
  /** A past season's outstanding targets can't be signed now, so they are left. */
  readonly past: boolean
  /** The wage bill against the active season's budget, or `null` with none to show. */
  readonly budget: { readonly headroom: number; readonly period: WagePeriod } | null
  /** The save's display currency. */
  readonly currency: string
}

/** The line under the screen's title. */
export function summaryText({
  label,
  toSell,
  toSign,
  signed,
  past,
  budget,
  currency,
}: PlanSummary): string {
  const targets = `${toSign} ${toSign === 1 ? 'target' : 'targets'} ${past ? 'left' : 'to sign'}`
  return [
    `${label} plan`,
    toSell === 0 ? 'nobody to sell' : `${toSell} to sell`,
    targets,
    `${signed} signed`,
    budget && budgetText(budget.headroom, budget.period, currency),
  ]
    .filter(Boolean)
    .join(' · ')
}

function budgetText(headroom: number, period: WagePeriod, currency: string): string {
  if (Math.round(headroom) === 0) {
    return 'on budget'
  }
  return isOverBudget(headroom)
    ? `${wageText(-headroom, period, currency)} over budget`
    : `${wageText(headroom, period, currency)} under budget`
}
