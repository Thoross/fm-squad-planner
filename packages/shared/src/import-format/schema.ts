/**
 * The canonical row and its validation (server ADR 0008 §3, §7, §8).
 *
 * **A canonical row is the player entity's own fields** — same `snake_case`
 * names, same vocabulary spellings — plus `positions` as slot codes, **plus
 * `selected_slot`**, an import-only column (client ADR 0014 §7). The schema is
 * derived from `playerFieldsSchema`, never written beside it, so a player field
 * changing changes the import with it.
 */
import { z } from 'zod'
import { playerFieldsSchema } from '../entities.js'
import { baseOf, isSlotCode } from '../catalogue/index.js'
import {
  rejection,
  rejectionsFromZodError,
  type Rejection,
  type RejectionContext,
  type ValidationResult,
} from '../rejection.js'
import {
  abilityRejections,
  catalogueRejections,
  playingTimeRejections,
} from '../validation/group-a.js'

/** The fields a row must carry. CA always travels with its scale. */
export const REQUIRED_FIELDS = [
  'name',
  'positions',
  'current_ability_stars',
  'current_ability_scale',
  'potential_floor',
  'potential_ceiling',
] as const

/**
 * The player fields a row may carry. Absent by design: `id`, `club_id`, the
 * stamps and `version` (the merge assigns them, so a file can never collide on
 * an id), and the hand-only fields FM never shows — `availability`,
 * `availability_note`, `notes` — so a re-import cannot reach what the user
 * typed (§3).
 */
export const OPTIONAL_FIELDS = [
  'best_position',
  'best_role',
  'age',
  'nationality',
  'playing_time',
  'contract_expiry',
  'contract_type',
  'ownership',
  'homegrown_status',
  'counts_as_foreign',
  'transfer_value_low',
  'transfer_value_high',
  'wage_amount',
  'wage_period',
  'hierarchy',
] as const

/**
 * Columns a row may carry that are **not player fields**: never stored on the
 * player, and consumed by the import alone. `selected_slot` is the slot the
 * player is picked at in FM's current lineup, and directs the depth placement
 * of the starting eleven (client ADR 0014 §7).
 */
export const IMPORT_ONLY_FIELDS = ['selected_slot'] as const
export type ImportOnlyField = (typeof IMPORT_ONLY_FIELDS)[number]

/** Every optional column: the player's, then the import's own. */
const SKIPPABLE_FIELDS: readonly string[] = [...OPTIONAL_FIELDS, ...IMPORT_ONLY_FIELDS]

/** Every column, in the order the format document and `toCsv` write them. */
export const CANONICAL_FIELDS = [
  ...REQUIRED_FIELDS,
  ...OPTIONAL_FIELDS,
  ...IMPORT_ONLY_FIELDS,
] as const
export type CanonicalField = (typeof CANONICAL_FIELDS)[number]
export type OptionalField = (typeof OPTIONAL_FIELDS)[number]

/** A player field's base schema, with the entity's `.default()` and `.nullable()` removed. */
function bare(schema: z.ZodDefault<z.ZodType>): z.ZodType {
  let inner: z.ZodType = schema.unwrap()
  if (inner instanceof z.ZodNullable) inner = inner.unwrap() as z.ZodType
  return inner
}

const fields = playerFieldsSchema.shape

/**
 * The optional fields, each **without** its default: defaults never apply on
 * an update (§7), so the row must say "not supplied" rather than "the default".
 */
const optionalShape = Object.fromEntries(
  OPTIONAL_FIELDS.map((field) => [field, bare(fields[field]).optional()]),
) as { [F in OptionalField]: z.ZodOptional<z.ZodType<z.output<(typeof fields)[F]> & {}>> }

/** At least one slot code. Unknown codes are a catalogue rejection, not a shape one. */
export const positionsSchema = z
  .array(z.string(), { error: 'Needs a list of positions.' })
  .min(1, { error: 'Needs at least one position.' })

/**
 * A slot code. Unknown codes are a catalogue rejection, not a shape one, and it
 * **need not be one of the row's `positions`**: FM lets a player start out of
 * position, so the review notes it rather than refusing the row.
 */
export const selectedSlotSchema = z.string({ error: 'Needs a slot code.' })

const neitherOrBoth = (a: unknown, b: unknown) => (a === undefined) === (b === undefined)

const playerRowSchema = z.strictObject({
  name: fields.name,
  positions: positionsSchema,
  current_ability_stars: fields.current_ability_stars,
  current_ability_scale: fields.current_ability_scale,
  potential_floor: fields.potential_floor,
  potential_ceiling: fields.potential_ceiling,
  ...optionalShape,
})

/**
 * One canonical row, as validated: the player's columns **`.extend()`ed with
 * the import-only ones**, so they are added to the derived schema rather than
 * written beside it. **Unknown fields are an error**, so a typo like
 * `wage_ammount` cannot be silently ignored (§4).
 *
 * The cross-field rules are the player's, restated for a row whose optional
 * fields may be absent: a transfer value or a wage is supplied whole or not
 * at all, because half of one cannot be merged onto a stored player sensibly.
 * The rules across rows — exactly eleven selected, each slot once, one `GK` —
 * are not the package's: they are review warnings in the client.
 */
export const canonicalRowSchema = playerRowSchema
  .extend({ selected_slot: selectedSlotSchema.optional() })
  .refine((row) => row.potential_ceiling >= row.potential_floor, {
    error: 'Potential cannot have a ceiling below its floor.',
    path: ['potential_ceiling'],
  })
  .refine((row) => neitherOrBoth(row.transfer_value_low, row.transfer_value_high), {
    error: 'A transfer value needs both ends — a single figure goes in both.',
    path: ['transfer_value_high'],
  })
  .refine(
    (row) =>
      row.transfer_value_low === undefined ||
      row.transfer_value_high === undefined ||
      (row.transfer_value_high as number) >= (row.transfer_value_low as number),
    { error: 'A transfer value cannot have a high below its low.', path: ['transfer_value_high'] },
  )
  .refine((row) => neitherOrBoth(row.wage_amount, row.wage_period), {
    error: 'A wage must record the period FM reported it in.',
    path: ['wage_period'],
  })

/**
 * A valid canonical row. An optional field is **absent** when not supplied —
 * never `null`: an empty CSV cell, a JSON `null` and a blank string all decode
 * to absent, because for an import they mean the same thing (§7: on an add the
 * entity's default applies, on an update the stored value is kept).
 */
export type CanonicalRow = z.output<typeof canonicalRowSchema>

/**
 * `null`, a missing key and a blank string are one thing in an import: "not
 * supplied". Collapse them before parsing so the row has one spelling of it.
 */
function dropUnsupplied(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    const optional = SKIPPABLE_FIELDS.includes(key)
    if (optional && (value === null || (typeof value === 'string' && value.trim() === ''))) {
      continue
    }
    out[key] = value
  }
  return out
}

/**
 * A best position is a base position, but FM's `Best Pos` can name a side slot
 * (`D (RC)`). An import **folds rather than rejects** (client ADR 0015 §5): a
 * known side slot becomes its base before validation, so `DCR` is stored as
 * `DC`. An unknown code is left alone for validation to reject.
 */
function foldBestPosition(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  const best = (raw as Record<string, unknown>)['best_position']
  if (typeof best !== 'string') return raw
  const base = baseOf(best)
  return base === undefined || base === best ? raw : { ...raw, best_position: base }
}

function labelOf(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null
  const name = (raw as Record<string, unknown>)['name']
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : null
}

/**
 * Validate one decoded row. Rejections are the package's per-row shape —
 * entity `player`, labelled with the row's name and indexed by its place in
 * the file — so the review screen's "won't be imported" group needs no copy of
 * its own (§8). Never throws.
 */
export function validateCanonicalRow(raw: unknown, index: number): ValidationResult<CanonicalRow> {
  const context: RejectionContext = { entity: 'player', label: labelOf(raw), index }

  const parsed = canonicalRowSchema.safeParse(foldBestPosition(dropUnsupplied(raw)))
  if (!parsed.success) {
    return { ok: false, rejections: rejectionsFromZodError(parsed.error, context) }
  }
  const row = parsed.data

  const found: Rejection[] = [
    ...abilityRejections(row, context),
    ...playingTimeRejections(row, context, row.best_position !== undefined),
    ...catalogueRejections('player', row, context),
  ]
  const seen = new Set<string>()
  row.positions.forEach((code, i) => {
    if (!isSlotCode(code)) {
      found.push(
        rejection(context, 'slot_code_unknown', `${code} is not a position the game defines.`, [
          'positions',
          i,
        ]),
      )
    } else if (seen.has(code)) {
      found.push(rejection(context, 'duplicate', `${code} is listed twice.`, ['positions', i]))
    }
    seen.add(code)
  })
  if (row.selected_slot !== undefined && !isSlotCode(row.selected_slot)) {
    found.push(
      rejection(
        context,
        'slot_code_unknown',
        `${row.selected_slot} is not a position the game defines.`,
        ['selected_slot'],
      ),
    )
  }

  return found.length > 0
    ? { ok: false, rejections: found }
    : { ok: true, value: row, rejections: [] }
}

/** One row kept, with its place in the file — the review screen's handle on it. */
export interface IndexedRow {
  readonly index: number
  readonly row: CanonicalRow
}

/** One row refused, with its place in the file and every reason. */
export interface RejectedRow {
  readonly index: number
  readonly raw: unknown
  readonly rejections: readonly Rejection[]
}

/**
 * Validate every decoded row, keeping the valid ones and listing the rest.
 * Import is a partial-success write: a rejected row never blocks the others (§8).
 */
export function validateCanonicalRows(rows: readonly unknown[]): {
  readonly accepted: readonly IndexedRow[]
  readonly rejected: readonly RejectedRow[]
} {
  const accepted: IndexedRow[] = []
  const rejected: RejectedRow[] = []
  rows.forEach((raw, index) => {
    const result = validateCanonicalRow(raw, index)
    if (result.ok) accepted.push({ index, row: result.value })
    else rejected.push({ index, raw, rejections: result.rejections })
  })
  return { accepted, rejected }
}
