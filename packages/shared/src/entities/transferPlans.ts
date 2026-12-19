import { z } from 'zod'
import { dateSchema, moneySchema, uuidSchema } from '../scalars.js'
import { stamps } from './utils.js'
import { prioritySchema, wagePeriodSchema } from '../vocabularies.js'

/** One per season. Holds a sell list of existing players and a buy list of targets. */
export const transferPlanSchema = z.object({
  id: uuidSchema,
  season_id: uuidSchema,
  notes: z.string().nullable().default(null),
  ...stamps,
})
export type TransferPlan = z.infer<typeof transferPlanSchema>

/** A sell-list entry: an existing player, with a priority. */
export const transferPlanSaleSchema = z.object({
  id: uuidSchema,
  plan_id: uuidSchema,
  player_id: uuidSchema,
  priority: prioritySchema.default('medium'),
  notes: z.string().nullable().default(null),
  ...stamps,
})
export type TransferPlanSale = z.infer<typeof transferPlanSaleSchema>

/**
 * A target's free-text name: optional, trimmed, and **blank stored as `null`**,
 * so "no name" has one spelling rather than `null`, `''` and `'  '`.
 */
const targetNameSchema = z
  .string()
  .trim()
  .nullable()
  .default(null)
  .transform((name) => (name === '' ? null : name))

/**
 * A buy-list entry: a name, a position, or both — a target need not be a named
 * player (client ADR 0023 §3) — with a role, a priority and notes. When signed
 * it is marked signed and **kept**, linked to the player it produced — and it
 * stays signed even if that player is later deleted, which is why `signed_at`
 * is not derived from the link.
 *
 * Name it with `targetDisplay`, never by reading `name` directly.
 */
export const transferPlanTargetSchema = z
  .object({
    id: uuidSchema,
    plan_id: uuidSchema,
    name: targetNameSchema,
    position_group: z.string().nullable().default(null),
    in_possession_role: z.string().nullable().default(null),
    priority: prioritySchema.default('medium'),
    notes: z.string().nullable().default(null),
    /**
     * What the target is expected to cost, kept for reference: it never counts
     * toward the wage bill (client ADR 0030). `null` is no expectation, not `0`.
     */
    expected_wage_amount: moneySchema.nullable().default(null),
    expected_wage_period: wagePeriodSchema.nullable().default(null),
    signed_at: dateSchema.nullable().default(null),
    signed_player_id: uuidSchema.nullable().default(null),
    ...stamps,
  })
  .refine((target) => target.name !== null || target.position_group !== null, {
    // Mirrors `check (name is not null or position_group is not null)`.
    error: 'A target needs a name or a position.',
    path: ['name'],
  })
  .refine((target) => target.signed_player_id === null || target.signed_at !== null, {
    error: 'A target linked to a player must record when it was signed.',
    path: ['signed_at'],
  })
  .refine(
    // Mirrors `check ((expected_wage_amount is null) = (expected_wage_period is null))`.
    (target) => (target.expected_wage_amount === null) === (target.expected_wage_period === null),
    {
      error: 'An expected wage needs both an amount and a period.',
      path: ['expected_wage_amount'],
    },
  )
export type TransferPlanTarget = z.infer<typeof transferPlanTargetSchema>

/** What a target is named by: the fields `targetDisplay` reads. */
export type TargetDisplayFields = Pick<
  TransferPlanTarget,
  'name' | 'position_group' | 'in_possession_role'
>

/**
 * How a target reads wherever it is named — the buy list, the *Sign a player*
 * picker, the confirm when Advance Season is undone (client ADR 0023 §3), and
 * any message the server writes about one, so both halves say the same thing.
 *
 * Its name if it has one, otherwise its position: the group, then the role if
 * one is set — `Centre-Back · Ball-Playing Centre-Back`. A named target is its
 * name alone; the role is not appended to it.
 *
 * A target with neither name nor group fails the schema, so the last fallback
 * is only reachable for a record that has not been validated.
 */
export function targetDisplay(target: TargetDisplayFields): string {
  const name = target.name?.trim()
  if (name) return name
  const group = target.position_group?.trim()
  if (!group) return 'Unnamed target'
  const role = target.in_possession_role?.trim()
  return role ? `${group} · ${role}` : group
}
