/**
 * The two shared validation groups, and the one call that applies both.
 *
 * Group C — the rules that need a session — is not here by design. It belongs
 * to the API's authorisation layer (client ADR 0001).
 */
export * from './group-a.js'
export * from './group-b.js'

import { saveBundleSchema, type SaveBundle } from '../entities.js'
import { rejectionsFromZodError, type Rejection, type ValidationResult } from '../rejection.js'
import { validateSaveBundle } from './group-b.js'

/**
 * Validate a whole save: Group A on every record, then Group B across them.
 *
 * Group B runs only once Group A has passed, because a cross-entity rule
 * cannot be judged against a record whose own fields are not yet sound — and
 * reporting both would bury the real failure under its consequences.
 */
export function validateSave(input: unknown): ValidationResult<SaveBundle> {
  const parsed = saveBundleSchema.safeParse(input)
  if (!parsed.success) {
    return {
      ok: false,
      rejections: rejectionsFromZodError(parsed.error, { entity: 'save' }),
    }
  }

  const rejections: readonly Rejection[] = validateSaveBundle(parsed.data)
  if (rejections.length > 0) return { ok: false, rejections }

  return { ok: true, value: parsed.data, rejections: [] }
}
