// Signing a buy-list target (ADR 0023 §6 and its amendment to ADR 0006): which
// targets can be signed, what the create form's sign entry opens with, and
// the one batch that makes the player and marks the target signed.
import {
  rejection,
  type SaveBundle,
  type TransferPlanTarget,
  type WagePeriod,
} from '@thoross/fm-squad-planner-shared'
import { baseOf, slotCodesOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import type { Prefill } from '#lib/players/draft.ts'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import type { EditResult } from '#lib/save/active-save.svelte.ts'
import type { Edit } from '#lib/save/write-queue.ts'
import { byPriority, planOf } from './plan.ts'

/** The season's unsigned targets, in the buy list's order (ADR 0023 §5). */
export function outstandingTargets(save: SaveBundle, seasonId: string): TransferPlanTarget[] {
  const plan = planOf(save, seasonId)
  return byPriority(
    save.transfer_plan_targets.filter((t) => t.plan_id === plan?.id && t.signed_at === null),
  )
}

/**
 * What the sign entry opens with: the target's name, or none for a
 * position-only target, its role, the wage period, and its position where the group narrows to
 * one base position (a Centre-Back is `DC`; a Full-Back may be `DR` or `DL`).
 * The form's positions grid holds it, and an empty set is refused at save.
 * A target has no contract, so it opens to `seasonEnd`, as a new player does.
 */
export function signPrefill(
  target: Pick<TransferPlanTarget, 'name' | 'position_group' | 'in_possession_role'>,
  wagePeriod: WagePeriod,
  seasonEnd: string | null,
): Prefill & {
  readonly name: string
  readonly positions: SlotCode[]
  readonly bestRole: string
  readonly contractExpiry: string | null
} {
  const bases =
    target.position_group === null
      ? []
      : [...new Set(slotCodesOf(target.position_group).map((code) => baseOf(code)!))]
  return {
    name: target.name ?? '',
    positions: bases.length === 1 ? bases : [],
    bestRole: target.in_possession_role ?? '',
    wagePeriod,
    contractExpiry: seasonEnd,
  }
}

/**
 * The player created and the target marked signed on `signedOn`, linked to
 * them, as one batch; `null` for a target already signed or gone, which can't
 * be signed again.
 */
export function signTarget(
  save: SaveBundle,
  targetId: string,
  { player, positions }: PlayerWithPositions,
  signedOn: string,
): Edit[] | null {
  const target = save.transfer_plan_targets.find((t) => t.id === targetId)
  if (target === undefined || target.signed_at !== null) {
    return null
  }
  return [
    { op: 'create', entity: 'player', row: player, positions },
    {
      op: 'update',
      entity: 'transfer_plan_target',
      row: { ...target, signed_at: signedOn, signed_player_id: player.id },
    },
  ]
}

/** Why a second signing of one target is refused, in the form's footer. */
export const ALREADY_SIGNED = 'This target is already signed.'

/**
 * Sign the target today through `edit`, the active save's, as the create
 * form's save: the batch's own verdict, or a refusal shaped like one for a
 * target that was signed or removed while the form was open.
 */
export function sign(
  edit: (edits: Edit[]) => EditResult,
  save: SaveBundle,
  targetId: string,
  signed: PlayerWithPositions,
  signedOn: string = today(),
): EditResult {
  const edits = signTarget(save, targetId, signed, signedOn)
  if (edits === null) {
    const context = { entity: 'transfer_plan_target', id: targetId } as const
    return {
      ok: false,
      reason: 'invalid',
      rejections: [rejection(context, 'shape', ALREADY_SIGNED)],
    }
  }
  return edit(edits)
}

/** The local calendar date, as the package stores a date: `2027-08-14`. */
export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
