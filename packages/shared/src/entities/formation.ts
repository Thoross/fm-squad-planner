import { z } from 'zod'
import { nonEmptyTextSchema, uuidSchema } from '../scalars.js'
import { stamps } from './utils.js'

/** A named depth chart, club-scoped, shown as a tab. */
export const formationSchema = z.object({
  id: uuidSchema,
  club_id: uuidSchema,
  name: nonEmptyTextSchema,
  /** Tab order. */
  sort_order: z.number().int().default(0),
  ...stamps,
})
export type Formation = z.infer<typeof formationSchema>

/**
 * One slot code within a formation, carrying its configured depth and its two
 * roles. `position_group` is pinned to the slot code, and the roles to the
 * group — enforced by the Group B validator and by composite foreign keys.
 */
export const formationPositionSchema = z.object({
  id: uuidSchema,
  formation_id: uuidSchema,
  slot_code: z.string(),
  position_group: z.string(),
  /** How many ranked slots to draw. */
  depth: z.number().int().min(1).max(10).default(2),
  in_possession_role: z.string().nullable().default(null),
  out_of_possession_role: z.string().nullable().default(null),
  sort_order: z.number().int().default(0),
  ...stamps,
})
export type FormationPosition = z.infer<typeof formationPositionSchema>

/**
 * A (formation position, rank) coordinate — rank 1 is first choice. A slot
 * exists in the data only when **filled**; an unfilled slot is the absence of
 * a row, and the configured depth says how many the UI draws.
 */
export const depthSlotSchema = z.object({
  id: uuidSchema,
  formation_position_id: uuidSchema,
  player_id: uuidSchema,
  rank: z.number().int().min(1, { error: 'Rank 1 is first choice; there is no rank 0.' }),
  ...stamps,
})
export type DepthSlot = z.infer<typeof depthSlotSchema>
