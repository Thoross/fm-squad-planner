import { z } from 'zod'
import { currencyCodeSchema, nonEmptyTextSchema, uuidSchema } from '../scalars.js'
import { gameLabelSchema, saveTypeSchema } from '../vocabularies.js'
import { stamps } from './utils.js'

/**
 * A manager profile — the root of everything a user owns. An account user may
 * hold any number; a local user has exactly one.
 */
export const saveSchema = z.object({
  id: uuidSchema,
  /** What the user calls the save. Not unique (client ADR 0031 section 3). */
  name: nonEmptyTextSchema,
  manager_name: nonEmptyTextSchema,
  save_type: saveTypeSchema,
  game_label: gameLabelSchema,
  /** A stored pointer, set explicitly rather than derived. */
  active_club_id: uuidSchema.nullable().default(null),
  // `is_active` is not a field of the save (server ADR 0009 section 4): the
  // active save is a per-user pointer, reported on `SaveSummary`.
  /** Presentational. No amount is converted and no arithmetic depends on it. */
  display_currency: currencyCodeSchema.default('GBP'),
  ...stamps,
})
export type Save = z.infer<typeof saveSchema>
