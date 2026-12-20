import { z } from 'zod'
import { dateSchema, moneySchema, nonEmptyTextSchema, starsSchema, uuidSchema } from '../scalars.js'
import {
  availabilitySchema,
  contractTypeSchema,
  currentAbilityScaleSchema,
  hierarchySchema,
  homegrownStatusSchema,
  ownershipSchema,
  wagePeriodSchema,
} from '../vocabularies.js'
import { playingTimeCategorySchema } from '../catalogue/index.js'
import { stamps } from './utils.js'

/** Why an age FM doesn't allow is refused. */
const AGE_OUT_OF_RANGE = 'Age must be a whole number between 14 and 50.'

/**
 * A player's fields with no cross-field rules — the object `playerSchema`
 * refines. Exported because Zod 4 refuses `.pick()` on a refined object, and
 * the canonical import row (`./import-format`, server ADR 0008 §3) is derived
 * from these fields rather than written beside them.
 */
export const playerFieldsSchema = z.object({
  id: uuidSchema,
  club_id: uuidSchema,
  name: nonEmptyTextSchema,
  age: z
    .number()
    .int({ error: AGE_OUT_OF_RANGE })
    .min(14, { error: AGE_OUT_OF_RANGE })
    .max(50, { error: AGE_OUT_OF_RANGE })
    .nullable()
    .default(null),
  /**
   * A nation code from the catalogue's `NATIONS`: ISO 3166-1 alpha-2, plus
   * `XK` and the four home nations as `GB-ENG`/`GB-SCT`/`GB-WLS`/`GB-NIR`,
   * never `GB` (server ADR 0008 §9, client ADR 0013). Being a *known* code is
   * checked by the Group A validator, like a slot code.
   */
  nationality: z.string().nullable().default(null),
  /** A slot code; checked against the catalogue by the Group A validator. */
  best_position: z.string().nullable().default(null),
  /**
   * FM's suggested role, abbreviated (`NGK`, `CHF`). Unchecked text: the
   * catalogue holds only full role names, so there is no
   * abbreviation-to-role mapping to validate against (server ADR 0002).
   */
  best_role: z.string().nullable().default(null),

  /** Required, and never without its scale. */
  current_ability_stars: starsSchema,
  current_ability_scale: currentAbilityScaleSchema,
  /** Potential is a range, always on the first-team scale — hence no scale field. */
  potential_floor: starsSchema,
  potential_ceiling: starsSchema,

  contract_expiry: dateSchema.nullable().default(null),
  contract_type: contractTypeSchema.default('full_time'),
  /**
   * FM's agreed playing time, as a code from the catalogue's
   * `PLAYING_TIME_CATEGORIES`. Whether it fits the player's best position —
   * a goalkeeper's list or an outfield player's — is checked by the Group A
   * validator, since it needs both fields.
   */
  playing_time: playingTimeCategorySchema.nullable().default(null),
  ownership: ownershipSchema.default('owned'),
  homegrown_status: homegrownStatusSchema.default('none'),
  /**
   * Whether FM counts the player against the league's foreign player limit,
   * as FM reports it on the registration screen (client ADR 0021). **Not
   * derived from nationality**: the rule is the league's, and FM has already
   * applied it. `null` is unknown — never read as `false`.
   */
  counts_as_foreign: z.boolean().nullable().default(null),
  availability: availabilitySchema.default('available'),
  availability_note: z.string().nullable().default(null),

  transfer_value_low: moneySchema.nullable().default(null),
  transfer_value_high: moneySchema.nullable().default(null),
  /** `null` means **no wage** — amateur, some youth contracts — and is not `0`. */
  wage_amount: moneySchema.nullable().default(null),
  wage_period: wagePeriodSchema.nullable().default(null),

  hierarchy: hierarchySchema.default('other'),
  notes: z.string().nullable().default(null),
  ...stamps,
})

/**
 * First-class and club-scoped. A player exists independently of any formation
 * — the point of the rebuild — so nothing on the formation side owns one.
 */
export const playerSchema = playerFieldsSchema
  .refine((player) => player.potential_ceiling >= player.potential_floor, {
    error: 'Potential cannot have a ceiling below its floor.',
    path: ['potential_ceiling'],
  })
  .refine(
    (player) => (player.transfer_value_low === null) === (player.transfer_value_high === null),
    {
      error: 'A transfer value needs both ends of the range.',
      path: ['transfer_value_high'],
    },
  )
  .refine(
    (player) =>
      player.transfer_value_low === null ||
      player.transfer_value_high === null ||
      player.transfer_value_high >= player.transfer_value_low,
    {
      error: 'A transfer value cannot have a high below its low.',
      path: ['transfer_value_high'],
    },
  )
  .refine((player) => (player.wage_amount === null) === (player.wage_period === null), {
    error: 'A wage must record the period FM reported it in.',
    path: ['wage_period'],
  })
export type Player = z.infer<typeof playerSchema>

/**
 * Set membership, not an entity: no UUID and no `updated_at`, because a row is
 * present or absent and there is no state for last-write-wins to arbitrate. A
 * player's position set travels with the player, replaced wholesale.
 */
export const playerPositionSchema = z.object({
  player_id: uuidSchema,
  /** A slot code with a side — `D (RC), WB (R)` expands to `{DCR, DCL, WBR}`. */
  slot_code: z.string(),
})
export type PlayerPosition = z.infer<typeof playerPositionSchema>
