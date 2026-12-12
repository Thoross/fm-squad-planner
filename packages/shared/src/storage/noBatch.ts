import { z } from 'zod'
import { uuidSchema } from '../scalars.js'
import { saveBundleSchema } from '../entities.js'

/** `POST /v1/saves` — a whole save under one batch key; idempotent on retry. */
export const createSaveRequestSchema = z.object({
  batch_id: uuidSchema,
  document: saveBundleSchema,
})
export type CreateSaveRequest = z.infer<typeof createSaveRequestSchema>

/** `PUT /v1/active-save` — unconditional, last-write-wins, no batch key. */
export const setActiveSaveRequestSchema = z.object({ save_id: uuidSchema })

/**
 * `POST /v1/capacity-check` — the UTF-8 length of the document's JSON.
 * Advisory: `createSave` enforces the cap itself. Remote-only, so not on
 * `SaveStore`.
 */
export const capacityCheckRequestSchema = z.object({ bytes: z.number().int().min(0) })
