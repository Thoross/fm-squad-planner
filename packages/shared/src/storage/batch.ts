import { z } from 'zod'
import { ENTITY_SCHEMAS, versionSchema, type EntityName, type SaveBundle } from '../entities.js'
import {
  rejection,
  rejectionsFromZodError,
  type Rejection,
  type RejectionContext,
  type ValidationResult,
} from '../rejection.js'
import { validateRecord } from '../validation/group-a.js'
import { validateSaveBundle } from '../validation/group-b.js'
import { snapshotSchema, type Snapshot } from './snapshot.js'
import { uuidSchema } from '../scalars.js'
/**
 * The entities a batch writes. `player_position` is not one: it has no id and
 * no version, and a player's set travels **with the player** — replaced
 * wholesale on the player's create or update, guarded by the player's version
 * (server ADR 0006).
 */
export const BATCH_ENTITIES = [
  'save',
  'club',
  'season',
  'player',
  'formation',
  'formation_position',
  'depth_slot',
  'transfer_plan',
  'transfer_plan_sale',
  'transfer_plan_target',
] as const satisfies readonly EntityName[]
export type BatchEntity = (typeof BATCH_ENTITIES)[number]

/**
 * The save row is only ever **updated** by a batch. It is created by
 * `createSave` and deleted by `deleteSave`, both outside batches.
 */
export const CREATABLE_ENTITIES = BATCH_ENTITIES.filter(
  (entity): entity is Exclude<BatchEntity, 'save'> => entity !== 'save',
) as [Exclude<BatchEntity, 'save'>, ...Exclude<BatchEntity, 'save'>[]]
export type CreatableEntity = Exclude<BatchEntity, 'save'>

/** A row of an entity, as its schema parses it. */
export type EntityRow<E extends EntityName> = z.infer<(typeof ENTITY_SCHEMAS)[E]>

/** Slot codes replacing a player's whole position set. Absent means unchanged. */
type PositionsField<E extends BatchEntity> = E extends 'player'
  ? { readonly positions?: readonly string[] }
  : { readonly positions?: never }

/** A create carries **no** `version`: that is what makes it a create. */
export type CreateWrite = {
  [E in CreatableEntity]: {
    readonly op: 'create'
    readonly entity: E
    readonly row: Omit<EntityRow<E>, 'version'>
  } & PositionsField<E>
}[CreatableEntity]

/** An update carries the whole row, with the **base** `version` it is conditional on. */
export type UpdateWrite = {
  [E in BatchEntity]: {
    readonly op: 'update'
    readonly entity: E
    readonly row: EntityRow<E> & { readonly version: number }
  } & PositionsField<E>
}[BatchEntity]

/** A delete names the row and the base `version` it is conditional on. */
export type DeleteWrite = {
  [E in CreatableEntity]: {
    readonly op: 'delete'
    readonly entity: E
    readonly id: string
    readonly version: number
  }
}[CreatableEntity]

export type BatchWrite = CreateWrite | UpdateWrite | DeleteWrite

/**
 * One user action's writes, applied atomically or not ast all, scoped to one
 * save.
 *
 * - **`batch_id` is minted by the caller**, once, when the batch is built. A
 *   retry resends the same `Batch`, so the idempotency key is the same.
 * - **`snapshot`** stores the undo record in the batch's transaction,
 *   replacing any existing one. **`consume_snapshot`** deletes it in the
 *   batch's transaction — an undo, or a batch that made the undo moot. A
 *   batch never carries both.
 * - A row is written **at most once** per batch.
 */
export interface Batch {
  readonly batch_id: string
  readonly writes: readonly BatchWrite[]
  readonly snapshot?: Snapshot
  readonly consume_snapshot?: true
}

/** The id a write touches. */
export function writeId(write: BatchWrite): string {
  return write.op === 'delete' ? write.id : write.row.id
}

/* jscpd:ignore-start */
const writeEnvelopeSchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('create'),
    entity: z.enum(CREATABLE_ENTITIES),
    row: z.record(z.string(), z.unknown()),
    positions: z.array(z.string()).optional(),
  }),
  z.strictObject({
    op: z.literal('update'),
    entity: z.enum(BATCH_ENTITIES),
    row: z.record(z.string(), z.unknown()),
    positions: z.array(z.string()).optional(),
  }),
  z.strictObject({
    op: z.literal('delete'),
    entity: z.enum(CREATABLE_ENTITIES),
    id: uuidSchema,
    version: versionSchema,
  }),
])
/* jscpd:ignore-end */

const batchEnvelopeSchema = z.strictObject({
  batch_id: uuidSchema,
  writes: z.array(writeEnvelopeSchema).min(1, { error: 'A batch writes at least one row.' }),
  snapshot: z.unknown().optional(),
  consume_snapshot: z.literal(true).optional(),
})

/**
 * **Group A for a batch** — what can be judged with the batch alone.
 *
 * Every row through its entity's Group A rules (shapes, vocabularies, the
 * catalogue), a create without a `version` and an update or delete with one,
 * each row once, a player's position set drawn from real slot codes, and the
 * snapshot's shape — taken or consumed, never both.
 *
 * A rejection's `index` is the write's position in `batch.writes`. Returns the
 * parsed batch, with each row's defaults applied, or every rejection found.
 *
 * Group B is `validateSaveAfterBatch`, against the save as the batch would
 * leave it.
 */
export function validateBatch(input: unknown): ValidationResult<Batch> {
  const envelope = batchEnvelopeSchema.safeParse(input)
  if (!envelope.success) {
    return { ok: false, rejections: rejectionsFromZodError(envelope.error, { entity: 'batch' }) }
  }

  const found: Rejection[] = []
  const writes: BatchWrite[] = []
  const touched = new Set<string>()

  for (const [index, write] of envelope.data.writes.entries()) {
    const id = write.op === 'delete' ? write.id : write.row['id']
    const context: RejectionContext = {
      entity: write.entity,
      id: typeof id === 'string' ? id : null,
      index,
    }

    const key = `${write.entity}:${String(id)}`
    if (touched.has(key)) {
      found.push(
        rejection(context, 'duplicate', 'This row is written twice in one change.', ['id']),
      )
    }
    touched.add(key)

    if (write.op === 'delete') {
      writes.push(write as DeleteWrite)
      continue
    }

    const hasVersion = write.row['version'] !== undefined
    if (write.op === 'create' && hasVersion) {
      found.push(
        rejection(
          context,
          'shape',
          'A new row carries no version; one with a version is an update.',
          ['version'],
        ),
      )
    }
    if (write.op === 'update' && !hasVersion) {
      found.push(
        rejection(context, 'shape', 'An update needs the version it was based on.', ['version']),
      )
    }

    const parsed = validateRecord(write.entity, write.row, index)
    if (!parsed.ok) {
      found.push(...parsed.rejections)
      continue
    }

    let positions: string[] | undefined
    if (write.positions !== undefined) {
      if (write.entity !== 'player') {
        found.push(
          rejection(context, 'shape', 'Only a player carries a position set.', ['positions']),
        )
        continue
      }
      positions = []
      for (const slot_code of write.positions) {
        const position = validateRecord(
          'player_position',
          { player_id: (parsed.value as EntityRow<'player'>).id, slot_code },
          index,
        )
        if (!position.ok) found.push(...position.rejections)
        else if (positions.includes(slot_code)) {
          found.push(
            rejection(context, 'duplicate', `${slot_code} is in this player's positions twice.`, [
              'positions',
            ]),
          )
        } else positions.push(slot_code)
      }
    }

    writes.push({
      op: write.op,
      entity: write.entity,
      row: parsed.value,
      ...(positions === undefined ? {} : { positions }),
    } as BatchWrite)
  }

  const { snapshot: rawSnapshot, consume_snapshot } = envelope.data
  let snapshot: Snapshot | undefined
  if (rawSnapshot !== undefined && consume_snapshot === true) {
    found.push(
      rejection({ entity: 'batch' }, 'shape', 'One change cannot both take an undo and use it.', [
        'consume_snapshot',
      ]),
    )
  }
  if (rawSnapshot !== undefined) {
    const parsed = snapshotSchema.safeParse(rawSnapshot)
    if (parsed.success) snapshot = parsed.data
    else found.push(...rejectionsFromZodError(parsed.error, { entity: 'snapshot' }))
  }

  if (found.length > 0) return { ok: false, rejections: found }

  return {
    ok: true,
    value: {
      batch_id: envelope.data.batch_id,
      writes,
      ...(snapshot === undefined ? {} : { snapshot }),
      ...(consume_snapshot === undefined ? {} : { consume_snapshot }),
    },
    rejections: [],
  }
}

/**
 * **Group B for a batch**, against the save **as the batch would leave it** —
 * not just the batch's rows: a depth slot is valid only if its player is in
 * the club, and the player may not be in the batch.
 *
 * Every save-wide invariant (`validateSaveBundle`), plus the snapshot's: its
 * club and aged players exist, and `created_season_id` is a season of that
 * club **created by this same batch**.
 *
 * Computing `after` is the implementation's job — SQL on the server, the local
 * implementation's own apply in the browser.
 */
export function validateSaveAfterBatch(batch: Batch, after: SaveBundle): readonly Rejection[] {
  const found: Rejection[] = [...validateSaveBundle(after)]
  const snapshot = batch.snapshot
  if (snapshot === undefined) return found

  const context: RejectionContext = { entity: 'snapshot', id: null, label: null, index: null }
  if (!after.clubs.some((club) => club.id === snapshot.club_id)) {
    found.push(
      rejection(context, 'missing_parent', 'This undo names a club that is not in the save.', [
        'club_id',
      ]),
    )
  }

  const players = new Set(after.players.map((player) => player.id))
  for (const [index, id] of snapshot.aged_player_ids.entries()) {
    if (!players.has(id)) {
      found.push(
        rejection(context, 'missing_parent', 'This undo names a player who is not in the save.', [
          'aged_player_ids',
          index,
        ]),
      )
    }
  }

  const created = batch.writes.find(
    (write): write is Extract<CreateWrite, { entity: 'season' }> =>
      write.op === 'create' &&
      write.entity === 'season' &&
      write.row.id === snapshot.created_season_id,
  )
  if (created === undefined) {
    found.push(
      rejection(
        context,
        'missing_parent',
        'This undo names a season the same change does not create.',
        ['created_season_id'],
      ),
    )
  } else if (created.row.club_id !== snapshot.club_id) {
    found.push(
      rejection(context, 'wrong_club', 'The season this undo names belongs to another club.', [
        'created_season_id',
      ]),
    )
  }

  return found
}
