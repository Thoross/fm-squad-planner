// Project and validate optimistic edits, and encode a row with the store's base version.
import {
  validateBatch,
  validateSaveAfterBatch,
  type Batch,
  type BatchEntity,
  type BatchWrite,
  type CreatableEntity,
  type EntityRow,
  type Rejection,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { COLLECTION, deleteFromBundle } from '#lib/storage/local/apply.ts'

type RowOf<E extends BatchEntity> = Omit<EntityRow<E>, 'version'>

/** One row change a user action makes. A user action is a list of them. */
export type Edit =
  | {
      [E in CreatableEntity]: {
        readonly op: 'create'
        readonly entity: E
        readonly row: RowOf<E>
        /** A player's whole position set. */
        readonly positions?: readonly string[]
      }
    }[CreatableEntity]
  | {
      [E in BatchEntity]: {
        readonly op: 'update'
        readonly entity: E
        readonly row: RowOf<E>
        readonly positions?: readonly string[]
      }
    }[BatchEntity]
  | { readonly op: 'delete'; readonly entity: CreatableEntity; readonly id: string }

type Row = { readonly id: string; readonly version?: number }

/** The row `entity`/`id` in `doc`, or undefined. */
export function rowIn(doc: SaveBundle, entity: BatchEntity, id: string): Row | undefined {
  if (entity === 'save') {
    return doc.save.id === id ? doc.save : undefined
  }
  return (doc[COLLECTION[entity]] as readonly Row[]).find((row) => row.id === id)
}

/**
 * `doc` with `edits` applied as the user sees them. A row keeps the version it
 * was loaded with, and a delete takes its cascades with it but stamps nothing.
 */
export function applyEdits(doc: SaveBundle, edits: readonly Edit[]): SaveBundle {
  let next = structuredClone(doc)
  for (const edit of edits) {
    if (edit.op === 'delete') {
      next = deleteFromBundle(next, edit.entity, edit.id)
      continue
    }
    const existing = rowIn(next, edit.entity, edit.row.id)
    const row = { ...structuredClone(edit.row) } as Record<string, unknown>
    delete row.version
    if (existing?.version !== undefined) {
      row.version = existing.version
    }
    if (edit.entity === 'save') {
      next.save = row as SaveBundle['save']
    } else {
      const rows = next[COLLECTION[edit.entity]] as unknown as Record<string, unknown>[]
      const at = rows.findIndex((r) => r.id === edit.row.id)
      if (at === -1) {
        rows.push(row)
      } else {
        rows[at] = row
      }
    }
    if (edit.positions !== undefined) {
      next.player_positions = [
        ...next.player_positions.filter((p) => p.player_id !== edit.row.id),
        ...edit.positions.map((slot_code) => ({ player_id: edit.row.id, slot_code })),
      ]
    }
  }
  return next
}

/**
 * Validate a user action before it is applied (ADR 0002 §5): Group A over the
 * batch the edits stand for, then Group B over the save as they leave it.
 * Pass the projected save when the caller already has it.
 */
export function checkEdits(
  before: SaveBundle,
  edits: readonly Edit[],
  after = applyEdits(before, edits),
): readonly Rejection[] {
  const writes = edits.flatMap((edit): BatchWrite[] => {
    if (edit.op === 'delete') {
      const version = rowIn(before, edit.entity, edit.id)?.version
      return version === undefined ? [] : [{ ...edit, version }]
    }
    return [
      writeFor(
        edit.entity,
        rowIn(after, edit.entity, edit.row.id),
        rowIn(before, edit.entity, edit.row.id),
        edit.positions,
      ),
    ]
  })
  const batch: Batch = { batch_id: crypto.randomUUID(), writes }
  // Deleting a row not yet stored is no write at all, and an empty batch is
  // no batch: only the save as it would be is left to check.
  if (writes.length === 0) {
    return validateSaveAfterBatch(batch, after)
  }
  return batchRejections(batch, after)
}

function batchRejections(batch: Batch, after: SaveBundle): readonly Rejection[] {
  const parsed = validateBatch(batch)
  return parsed.ok ? validateSaveAfterBatch(parsed.value, after) : parsed.rejections
}

/** A create, or an update on the base version, for the row as `doc` holds it. */
export function writeFor(
  entity: BatchEntity,
  current: Row | undefined,
  base: Row | undefined,
  positions: readonly string[] | undefined,
): BatchWrite {
  const row = structuredClone(current) as Row
  const extra = positions === undefined ? {} : { positions: [...positions] }
  if (base?.version === undefined) {
    const created: { version?: number } = { ...row }
    delete created.version
    return { op: 'create', entity, row: created, ...extra } as unknown as BatchWrite
  }
  return {
    op: 'update',
    entity,
    row: { ...row, version: base.version },
    ...extra,
  } as unknown as BatchWrite
}
