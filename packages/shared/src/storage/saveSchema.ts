import { z } from 'zod'
import { saveBundleSchema, saveSchema } from '../entities.js'
import { nonEmptyTextSchema, timestampSchema } from '../scalars.js'
import { revisionSchema } from './wire.js'

/** A whole save as one nested document plus its revision — one `loadSave`. */
export const loadedSaveSchema = z.object({
  revision: revisionSchema,
  document: saveBundleSchema,
})
export type LoadedSave = z.infer<typeof loadedSaveSchema>

/**
 * One row of `listSaves`. `is_active` is **derived** from the per-user pointer
 * and read-only; it is not a field of `Save`. A local save is always active.
 */
export const saveSummarySchema = saveSchema
  .pick({ id: true, name: true, manager_name: true, save_type: true, game_label: true })
  .extend({
    /** When a batch last moved the save's revision, or its creation. */
    edited_at: timestampSchema,
    /** The active club's, or null with no active club. */
    club_name: nonEmptyTextSchema.nullable(),
    /** The active club's active season's, or null with either missing. */
    season_label: nonEmptyTextSchema.nullable(),
    is_active: z.boolean(),
  })
export type SaveSummary = z.infer<typeof saveSummarySchema>
