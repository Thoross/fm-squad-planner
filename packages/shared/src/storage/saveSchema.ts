import { z } from 'zod'
import { saveBundleSchema, saveSchema } from '../entities.js'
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
  .pick({ id: true, manager_name: true, save_type: true, game_label: true })
  .extend({ is_active: z.boolean() })
export type SaveSummary = z.infer<typeof saveSummarySchema>
