/**
 * The glossary's entities, as Zod schemas with the TypeScript types derived
 * from them — one definition per entity, not a schema beside a hand-written
 * interface that can drift from it.
 *
 * ## Field naming follows the DDL
 *
 * Fields are `snake_case`, exactly as the server's columns are. The glossary's
 * standing invariant is that "neither side's shape may be one the other cannot
 * mirror closely", and a camelCase mirror would put a translation layer
 * between the two halves that nothing in the design asks for.
 *
 * **Client ticket 05 (the storage interface contract) owns this choice and may
 * overturn it.** It is recorded here because the package could not be built
 * without picking one, and pre-1.0 it is a rename behind one module.
 *
 * ## What is deliberately absent
 *
 * - **`user_id`.** Ownership is Group C — the server's authorisation layer —
 *   and a local save has no user at all. The API adds the column; the domain
 *   record does not carry it.
 * - **Reference-data validity.** A slot code or role being real is checked
 *   against `./catalogue` by the Group A and Group B validators, not by these
 *   schemas, so an entity schema stays usable for a record the catalogue has
 *   not been consulted for yet.
 * - **`created_at` / `updated_at` are optional.** The server sets them. A
 *   record created locally has not been stamped yet.
 *
 * ## `version` marks persistence
 *
 * Every entity except `player_position` carries an optional `version`: the
 * row version server ADR 0006 issues, and the local implementation issues the
 * same way (client ADR 0002 section 7). **Its presence means the row has been
 * persisted.** A record without one is a create; a record with one names the
 * base version an update or delete is conditional on. `player_position` has no
 * version because the player's own version guards the set.
 *
 * `revision` is not an entity field. It belongs to the save as a whole and
 * sits beside the graph on `LoadedSave` (see `./storage.js`).
 */
import { z } from 'zod'
import {
  clubSchema,
  depthSlotSchema,
  formationPositionSchema,
  formationSchema,
  playerPositionSchema,
  playerSchema,
  saveSchema,
  seasonSchema,
  transferPlanSaleSchema,
  transferPlanSchema,
  transferPlanTargetSchema,
} from './entities/index.js'
export * from './entities/index.js'

/** Every entity schema, keyed by the entity name the rejection shape reports. */
export const ENTITY_SCHEMAS = {
  save: saveSchema,
  club: clubSchema,
  season: seasonSchema,
  player: playerSchema,
  player_position: playerPositionSchema,
  formation: formationSchema,
  formation_position: formationPositionSchema,
  depth_slot: depthSlotSchema,
  transfer_plan: transferPlanSchema,
  transfer_plan_sale: transferPlanSaleSchema,
  transfer_plan_target: transferPlanTargetSchema,
} as const

/** The entity names, used verbatim in rejections and in the glossary. */
export type EntityName = keyof typeof ENTITY_SCHEMAS
export const ENTITY_NAMES = Object.keys(ENTITY_SCHEMAS) as [EntityName, ...EntityName[]]

/**
 * A whole save, as the upload and the import review screen see it — the unit
 * every Group B invariant is checked against, because "one save is enough" is
 * what makes those rules shareable rather than server-only.
 */
export const saveBundleSchema = z.object({
  save: saveSchema,
  clubs: z.array(clubSchema).default([]),
  seasons: z.array(seasonSchema).default([]),
  players: z.array(playerSchema).default([]),
  player_positions: z.array(playerPositionSchema).default([]),
  formations: z.array(formationSchema).default([]),
  formation_positions: z.array(formationPositionSchema).default([]),
  depth_slots: z.array(depthSlotSchema).default([]),
  transfer_plans: z.array(transferPlanSchema).default([]),
  transfer_plan_sales: z.array(transferPlanSaleSchema).default([]),
  transfer_plan_targets: z.array(transferPlanTargetSchema).default([]),
})
export type SaveBundle = z.infer<typeof saveBundleSchema>
