// ---------------------------------------------------------------------------
// Outcomes
// ---------------------------------------------------------------------------

import { z } from 'zod'
import { revisionSchema, type Revision } from './wire.js'
import type { ConflictRow, StaleRow, WrittenVersion } from './version.js'
import { rejectionSchema, type Rejection } from '../rejection.js'
import { BATCH_ENTITIES } from './batch.js'
import { uuidSchema } from '../scalars.js'
import { ENTITY_SCHEMAS, versionSchema } from '../entities.js'

/**
 * The expected outcomes of a write — values, not errors, because a conflict is
 * normal under conditional writes.
 *
 * - **`applied`**: each written row's new `version` and the save's new
 *   `revision`.
 * - **`conflict`**: every refused row, `stale` with the current row or
 *   `gone`, and the save's current `revision`. **The caller always reloads the
 *   whole save**; the current rows are there to tell the user what changed,
 *   not to merge.
 * - **`invalid`**: the package's per-row rejections. The caller validated
 *   first, so this means a bug or a tampered client.
 *
 * Every outcome carries the `batch_id` it answers.
 */
export type BatchResult =
  | {
      readonly outcome: 'applied'
      readonly batch_id: string
      readonly revision: Revision
      readonly versions: readonly WrittenVersion[]
    }
  | {
      readonly outcome: 'conflict'
      readonly batch_id: string
      readonly revision: Revision
      readonly rows: readonly ConflictRow[]
    }
  | {
      readonly outcome: 'invalid'
      readonly batch_id: string
      readonly rejections: readonly Rejection[]
    }

const batchEntitySchema = z.enum(BATCH_ENTITIES)

const staleRowSchema = z.union(
  BATCH_ENTITIES.map((entity) =>
    z.object({
      reason: z.literal('stale'),
      entity: z.literal(entity),
      id: uuidSchema,
      current: ENTITY_SCHEMAS[entity],
    }),
  ) as unknown as readonly [z.ZodType<StaleRow>, ...z.ZodType<StaleRow>[]],
)

const conflictRowSchema: z.ZodType<ConflictRow> = z.union([
  staleRowSchema,
  z.object({ reason: z.literal('gone'), entity: batchEntitySchema, id: uuidSchema }),
])

/** The wire form of a `BatchResult` — the body of a `200`/`201`, `409` or `422`. */
export const batchResultSchema: z.ZodType<BatchResult> = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('applied'),
    batch_id: uuidSchema,
    revision: revisionSchema,
    versions: z.array(
      z.object({ entity: batchEntitySchema, id: uuidSchema, version: versionSchema }),
    ),
  }),
  z.object({
    outcome: z.literal('conflict'),
    batch_id: uuidSchema,
    revision: revisionSchema,
    rows: z.array(conflictRowSchema),
  }),
  z.object({
    outcome: z.literal('invalid'),
    batch_id: uuidSchema,
    rejections: z.array(rejectionSchema),
  }),
])

/**
 * `deleteSave`'s outcome. Deleting is conditional on the caller's revision
 * (server ADR 0009 section 5): a save that moved since it was loaded is a
 * `conflict` carrying the current revision, and the caller reloads and asks
 * again. A save already gone counts as `deleted`.
 */
export type DeleteSaveResult =
  | { readonly outcome: 'deleted' }
  | { readonly outcome: 'conflict'; readonly revision: Revision }

/** The wire form of `deleteSave`'s `409` body. */
export const deleteSaveConflictSchema = z.object({
  outcome: z.literal('conflict'),
  revision: revisionSchema,
})
