/**
 * The per-row rejection shape, and its formatter.
 *
 * One shape serves **both** consumers, deliberately: the local review screen
 * after an import with no server in sight, and the body the API returns on a
 * bad write. If each side formatted its own, the client would grow two code
 * paths for displaying one failure — "validation lives in one place" false
 * again in a new way (client ADR 0001).
 *
 * Server ticket 12 decides only the **HTTP envelope** around this; the shape
 * and the wording are this package's.
 *
 * Import is a partial-success write: the valid rows are saved, the rejected
 * ones are listed, and the user is told **which players** were dropped — which
 * is why a rejection carries a `label` and not only a field path.
 */
import { z } from 'zod'
import { ENTITY_NAMES, type EntityName } from './entities.js'

/**
 * A stable code for the rule that rejected the row, so a consumer can branch
 * or group on it without matching on prose.
 *
 * - `shape` — a Group A field-level failure: type, range, vocabulary, half steps
 * - `missing_parent` — a reference pointing at a record that is not in the save
 * - `wrong_club` — a reference crossing a club boundary
 * - `role_not_valid_for_position` — a role outside its position group
 * - `slot_code_unknown` — not a slot code the catalogue defines
 * - `best_position_not_base` — a best position that is a known slot code but
 *   not one of the 14 base positions (client ADR 0015 §5)
 * - `nation_unknown` — not a nation code the catalogue defines
 * - `ca_above_potential` — a first-team current ability above the top of the
 *   player's potential (client ADR 0016 §8)
 * - `playing_time_not_for_position` — a goalkeeper's playing-time category on
 *   an outfield player, or an outfield player's on a goalkeeper
 * - `duplicate` — a uniqueness rule: a player twice in one position, two
 *   seasons overlapping, one row written twice in a batch
 * - `rank_gap` — a formation position's filled ranks are not exactly 1..n
 * - `formation_size` — a formation without exactly eleven positions, one of
 *   them `GK` (client ADR 0019 §5)
 * - `dangling_pointer` — an active-club/season/formation pointer outside its parent
 */
export const REJECTION_RULES = [
  'shape',
  'missing_parent',
  'wrong_club',
  'role_not_valid_for_position',
  'slot_code_unknown',
  'best_position_not_base',
  'nation_unknown',
  'ca_above_potential',
  'playing_time_not_for_position',
  'duplicate',
  'rank_gap',
  'formation_size',
  'dangling_pointer',
] as const
export type RejectionRule = (typeof REJECTION_RULES)[number]

/**
 * What a rejection is about: an entity, or — for a write batch — the batch
 * itself or the snapshot it carries, neither of which is a row of the save.
 */
export const REJECTION_SUBJECTS = [...ENTITY_NAMES, 'batch', 'snapshot'] as const
export type RejectionSubject = EntityName | 'batch' | 'snapshot'

/** One rejected record, or one rejected field of one record. */
export interface Rejection {
  /** Which entity the row is, named as the glossary names it. */
  readonly entity: RejectionSubject
  /** The record's client-generated UUID, where the row carried a usable one. */
  readonly id: string | null
  /**
   * A human label for the row — a player's name, a season's label — so the
   * review screen can name what it dropped rather than showing a row number.
   */
  readonly label: string | null
  /** Zero-based position in the submitted collection, where there was one. */
  readonly index: number | null
  readonly rule: RejectionRule
  /** The field path within the record; empty when the whole row is rejected. */
  readonly path: ReadonlyArray<string | number>
  /** User-facing, and the only string meant to be shown as-is. */
  readonly message: string
}

/** What every validator in this package returns. Never throws on invalid data. */
export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T; readonly rejections: readonly [] }
  | { readonly ok: false; readonly rejections: readonly Rejection[] }

/** Where a rejection came from, supplied by the caller that has the context. */
export interface RejectionContext {
  readonly entity: RejectionSubject
  readonly id?: string | null
  readonly label?: string | null
  readonly index?: number | null
}

function contextFields(
  context: RejectionContext,
): Pick<Rejection, 'entity' | 'id' | 'label' | 'index'> {
  return {
    entity: context.entity,
    id: context.id ?? null,
    label: context.label ?? null,
    index: context.index ?? null,
  }
}

/** Build a rejection that no Zod error produced — the Group B rules. */
export function rejection(
  context: RejectionContext,
  rule: RejectionRule,
  message: string,
  path: ReadonlyArray<string | number> = [],
): Rejection {
  return { ...contextFields(context), rule, path, message }
}

/**
 * Turn a Zod failure into rejections — one per issue, so a row with two bad
 * fields names both rather than only the first.
 *
 * Zod v4's issues are rich enough to do this without a hand-written formatter,
 * which is the reason Zod was chosen over Valibot (client ADR 0001).
 */
export function rejectionsFromZodError(
  error: z.ZodError,
  context: RejectionContext,
): readonly Rejection[] {
  return error.issues.map((issue) => ({
    ...contextFields(context),
    rule: 'shape' as const,
    path: [...issue.path] as ReadonlyArray<string | number>,
    message: issue.message,
  }))
}

/** How an entity name reads in a sentence. */
const ENTITY_LABELS: Record<RejectionSubject, { one: string; many: string }> = {
  save: { one: 'save', many: 'saves' },
  club: { one: 'club', many: 'clubs' },
  season: { one: 'season', many: 'seasons' },
  player: { one: 'player', many: 'players' },
  player_position: { one: 'player position', many: 'player positions' },
  formation: { one: 'formation', many: 'formations' },
  formation_position: { one: 'formation position', many: 'formation positions' },
  depth_slot: { one: 'depth slot', many: 'depth slots' },
  transfer_plan: { one: 'transfer plan', many: 'transfer plans' },
  transfer_plan_sale: { one: 'sell-list entry', many: 'sell-list entries' },
  transfer_plan_target: { one: 'transfer target', many: 'transfer targets' },
  batch: { one: 'change', many: 'changes' },
  snapshot: { one: 'undo record', many: 'undo records' },
}

/** How one rejection reads on its own: `Jude Bellingham — Stars go in half steps…`. */
export function formatRejection(item: Rejection): string {
  const who = item.label ?? (item.index === null ? null : `row ${item.index + 1}`)
  const field = item.path.length > 0 ? `${item.path.join('.')}: ` : ''
  return who === null ? `${field}${item.message}` : `${who} — ${field}${item.message}`
}

/**
 * The review screen's and the API body's summary: a heading per entity, then
 * one line per rejected row.
 *
 * The caller supplies no copy of its own, so the local screen and the HTTP
 * response say the same thing about the same data.
 */
export function formatRejections(rejections: readonly Rejection[]): string {
  if (rejections.length === 0) return ''

  const byEntity = new Map<RejectionSubject, Rejection[]>()
  for (const item of rejections) {
    const bucket = byEntity.get(item.entity)
    if (bucket === undefined) byEntity.set(item.entity, [item])
    else bucket.push(item)
  }

  const sections: string[] = []
  for (const [entity, items] of byEntity) {
    const labels = ENTITY_LABELS[entity]
    const rows = new Set(items.map((item) => item.id ?? item.label ?? item.index ?? item))
    const noun = rows.size === 1 ? labels.one : labels.many
    sections.push(
      `${rows.size} ${noun} rejected:\n${items.map((item) => `  - ${formatRejection(item)}`).join('\n')}`,
    )
  }
  return sections.join('\n\n')
}

/** The rejections that name a given record, for a per-row display. */
export function rejectionsFor(
  rejections: readonly Rejection[],
  entity: RejectionSubject,
  id: string,
): readonly Rejection[] {
  return rejections.filter((item) => item.entity === entity && item.id === id)
}

/**
 * The wire form of a rejection, for a consumer reading one off the network —
 * the remote implementation parsing a `422`'s `BatchResult`.
 */
export const rejectionSchema = z.object({
  entity: z.enum(REJECTION_SUBJECTS),
  id: z.string().nullable(),
  label: z.string().nullable(),
  index: z.number().int().min(0).nullable(),
  rule: z.enum(REJECTION_RULES),
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
})
