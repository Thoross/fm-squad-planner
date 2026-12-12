import { z } from 'zod'
import { dateSchema, nonEmptyTextSchema, uuidSchema } from '../scalars.js'
import { stamps } from './utils.js'

/**
 * A club managed within a save, with tenure dates rather than a run of
 * seasons. Leaving a club does not delete it.
 */
export const clubSchema = z
  .object({
    id: uuidSchema,
    save_id: uuidSchema,
    name: nonEmptyTextSchema,
    /** The club's current league; the league played *per season* is on the season. */
    league_name: z.string().nullable().default(null),
    tenure_start: dateSchema,
    /** Open means still in post. */
    tenure_end: dateSchema.nullable().default(null),
    active_season_id: uuidSchema.nullable().default(null),
    active_formation_id: uuidSchema.nullable().default(null),
    ...stamps,
  })
  .refine((club) => club.tenure_end === null || club.tenure_end >= club.tenure_start, {
    error: 'Tenure cannot end before it starts.',
    path: ['tenure_end'],
  })
export type Club = z.infer<typeof clubSchema>
