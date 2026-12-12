import { z } from 'zod'
import { countSchema, dateSchema, moneySchema, nonEmptyTextSchema, uuidSchema } from '../scalars.js'
import { wagePeriodSchema } from '../vocabularies.js'
import { stamps } from './utils.js'

/**
 * A label plus a real date range, never a derived one. Belongs to a club: the
 * same label may appear under two clubs, and seasons at different clubs may
 * overlap. Registration limits and the wage budget are scoped here, not to the
 * club, so a past season keeps the rules it was played under.
 */
export const seasonSchema = z
  .object({
    id: uuidSchema,
    club_id: uuidSchema,
    /** Free text — season naming differs by country. */
    label: nonEmptyTextSchema,
    start_date: dateSchema,
    end_date: dateSchema,
    league_name: z.string().nullable().default(null),

    wage_budget: moneySchema.nullable().default(null),
    wage_budget_period: wagePeriodSchema.nullable().default(null),

    squad_max: countSchema.nullable().default(null),
    foreign_player_max: countSchema.nullable().default(null),
    homegrown_nation_min: countSchema.nullable().default(null),
    homegrown_club_min: countSchema.nullable().default(null),
    loaned_in_max: countSchema.nullable().default(null),
    loaned_out_max: countSchema.nullable().default(null),

    counts_u21: z.boolean().default(true),
    counts_u18: z.boolean().default(true),
    counts_loaned_out: z.boolean().default(true),
    counts_youth_contract: z.boolean().default(true),
    counts_amateur_contract: z.boolean().default(true),
    ...stamps,
  })
  .refine((season) => season.end_date >= season.start_date, {
    error: 'A season cannot end before it starts.',
    path: ['end_date'],
  })
  .refine((season) => (season.wage_budget === null) === (season.wage_budget_period === null), {
    error: 'A wage budget must record the period FM reported it in.',
    path: ['wage_budget_period'],
  })
export type Season = z.infer<typeof seasonSchema>
