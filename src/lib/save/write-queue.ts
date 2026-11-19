// The write queue above the storage interface (ADR 0002 §4). Edits are applied
// to the in-memory save at once and remembered here per row; a batch is built
// from them only when it is dispatched, so it carries the versions the previous
// result returned. One batch is in flight per save, and edits made meanwhile
// join the next one.
//
// A plain `.ts` module: the active save hands it plain documents and reacts to
// what it reports.
import {
  isStorageError,
  validateBatch,
  validateSaveAfterBatch,
  type Batch,
  type BatchEntity,
  type BatchWrite,
  type CreatableEntity,
  type EntityRow,
  type Rejection,
  type Revision,
  type SaveBundle,
  type SaveStore,
  type Snapshot,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { makesMoot } from '#lib/season/undo.ts'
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

/**
 * Why the save was reloaded. `conflict`, `invalid` and `full` lost the
 * change, which the user is told; `stale` lost nothing.
 */
export type ReloadReason = 'conflict' | 'invalid' | 'full' | 'stale'

/** `held` means a batch could not be stored and waits for a retry. */
export type QueueStatus = 'idle' | 'saving' | 'held'

/** What the queue needs from the active save. */
export interface QueueHost {
  /** The in-memory save as it is now, edits included. */
  document(): SaveBundle
  revision(): Revision
  /** An applied batch's new versions and the save's new revision. */
  stamp(versions: readonly WrittenVersion[], revision: Revision): void
  /** Reload the whole save; nothing is queued by then. */
  reload(reason: ReloadReason): Promise<void>
  /** The stored save is newer than this code. */
  outdated(): void
  status(status: QueueStatus): void
  /** The save's Advance Season undo record, as last stored. */
  snapshot(): Snapshot | null
  /** An applied batch stored a new undo record, or consumed it. */
  snapshotChanged(snapshot: Snapshot | null): void
}

type Row = { readonly id: string; readonly version?: number }

type PendingWrite = {
  readonly entity: BatchEntity
  readonly id: string
  op: 'create' | 'update' | 'delete'
  /** A delete's base version, once known. */
  version?: number
  positions?: readonly string[]
}

const key = (entity: string, id: string) => `${entity}:${id}`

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
 * An invalid edit never enters the queue.
 */
export function checkEdits(before: SaveBundle, edits: readonly Edit[]): readonly Rejection[] {
  const after = applyEdits(before, edits)
  const writes = edits.flatMap((edit): BatchWrite[] => {
    if (edit.op === 'delete') {
      const version = rowIn(before, edit.entity, edit.id)?.version
      return version === undefined ? [] : [{ ...edit, version }]
    }
    return [
      writeFor(
        after,
        edit.entity,
        edit.row.id,
        rowIn(before, edit.entity, edit.row.id),
        edit.positions,
      ),
    ]
  })
  const batch: Batch = { batch_id: crypto.randomUUID(), writes }
  // Deleting a row not yet stored is no write at all, and an empty batch is
  // no batch: only the save as it would be is left to check.
  const parsed = writes.length === 0 ? { ok: true as const, value: batch } : validateBatch(batch)
  if (!parsed.ok) {
    return parsed.rejections
  }
  return validateSaveAfterBatch(parsed.value, after)
}

/** A create, or an update on the base version, for the row as `doc` holds it. */
function writeFor(
  doc: SaveBundle,
  entity: BatchEntity,
  id: string,
  base: Row | undefined,
  positions: readonly string[] | undefined,
): BatchWrite {
  const row = structuredClone(rowIn(doc, entity, id)) as Row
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

export class WriteQueue {
  readonly #pending = new Map<string, PendingWrite>()
  /** Advance Season and undo batches, built by the caller and sent unchanged, in order. */
  #prebuilt: Batch[] = []
  #inFlight: Batch | null = null
  #held: Batch | null = null
  #reloadWhenIdle = false
  #waiters: (() => void)[] = []
  /** From the first dispatch until the queue is idle or held. */
  #working = false

  constructor(
    private readonly store: SaveStore,
    private readonly saveId: string,
    private readonly host: QueueHost,
  ) {}

  /** Something is queued, in flight, or held. */
  get busy(): boolean {
    return (
      this.#pending.size > 0 ||
      this.#prebuilt.length > 0 ||
      this.#inFlight !== null ||
      this.#held !== null
    )
  }

  /**
   * Send a batch built above the queue — Advance Season or its undo (ADR 0004
   * §5) — as it is, after the batch in flight and ahead of any edit queued
   * later. The caller builds it once the queue has settled, so it carries the
   * versions the store holds, and has already applied it to the save.
   */
  send(batch: Batch): void {
    this.#prebuilt.push(batch)
    void this.#pump()
  }

  /**
   * Remember an action the host has already applied. `before` is the save as
   * it was just before. A row is written at most once per batch, so later
   * edits to a queued row fold into its write.
   */
  enqueue(before: SaveBundle, edits: readonly Edit[]): void {
    for (const edit of edits) {
      const id = edit.op === 'delete' ? edit.id : edit.row.id
      const k = key(edit.entity, id)
      const queued = this.#pending.get(k)
      if (edit.op === 'delete') {
        if (queued?.op === 'create') {
          this.#pending.delete(k)
          continue
        }
        // Re-inserted, so the batch keeps the order the actions were made in.
        this.#pending.delete(k)
        this.#pending.set(k, {
          entity: edit.entity,
          id,
          op: 'delete',
          version: rowIn(before, edit.entity, id)?.version,
        })
        continue
      }
      if (queued === undefined) {
        this.#pending.set(k, {
          entity: edit.entity,
          id,
          op: edit.op,
          positions: edit.positions,
        })
        continue
      }
      if (edit.positions !== undefined) {
        queued.positions = edit.positions
      }
    }
    void this.#pump()
  }

  /** Resend the held batch, unchanged, so its key is the same. */
  retry(): void {
    const held = this.#held
    if (held === null) {
      return
    }
    this.#held = null
    void this.#send(held)
  }

  /** Resolves once the queue has nothing left to do: idle, or held. */
  settled(): Promise<void> {
    if (!this.#working) {
      return Promise.resolve()
    }
    return new Promise((resolve) => this.#waiters.push(resolve))
  }

  #settle(): void {
    this.#working = false
    const waiters = this.#waiters
    this.#waiters = []
    for (const resolve of waiters) {
      resolve()
    }
  }

  #pump(): Promise<void> {
    if (this.#inFlight !== null || this.#held !== null) {
      return Promise.resolve()
    }
    const batch = this.#prebuilt.shift() ?? this.#build()
    if (batch === null) {
      return this.#idle()
    }
    return this.#send(batch)
  }

  /** The next batch, built now from the save as the host holds it. */
  #build(): Batch | null {
    const doc = this.host.document()
    const writes: BatchWrite[] = []
    for (const pending of this.#pending.values()) {
      if (pending.op === 'delete') {
        if (pending.version !== undefined) {
          writes.push({
            op: 'delete',
            entity: pending.entity as CreatableEntity,
            id: pending.id,
            version: pending.version,
          })
        }
        continue
      }
      const row = rowIn(doc, pending.entity, pending.id)
      if (row === undefined) {
        // Taken by a later delete's cascade, which the store runs too.
        continue
      }
      writes.push(writeFor(doc, pending.entity, pending.id, row, pending.positions))
    }
    this.#pending.clear()
    if (writes.length === 0) {
      return null
    }
    // A batch that makes the undo moot drops it too, so no Undo that can only
    // fail is offered.
    const moot = makesMoot(writes, this.host.snapshot())
    return {
      batch_id: crypto.randomUUID(),
      writes,
      ...(moot ? { consume_snapshot: true as const } : {}),
    }
  }

  async #send(batch: Batch): Promise<void> {
    this.#working = true
    this.#inFlight = batch
    this.host.status('saving')
    const revision = this.host.revision()
    let result
    try {
      result = await this.store.applyBatch(this.saveId, batch)
    } catch (error) {
      this.#inFlight = null
      if (isStorageError(error) && error.kind === 'full') {
        return this.#lose('full')
      }
      this.#held = batch
      this.host.status('held')
      if (isStorageError(error) && error.kind === 'outdated') {
        // Nothing is dropped: a newer build may still store it.
        this.host.outdated()
      }
      this.#settle()
      return
    }
    this.#inFlight = null
    if (result.outcome !== 'applied') {
      return this.#lose(result.outcome)
    }
    this.host.stamp(result.versions, result.revision)
    if (batch.snapshot !== undefined) {
      this.host.snapshotChanged(batch.snapshot)
    } else if (batch.consume_snapshot === true) {
      this.host.snapshotChanged(null)
    }
    for (const pending of this.#pending.values()) {
      if (pending.op === 'delete' && pending.version === undefined) {
        pending.version = result.versions.find(
          (v) => v.entity === pending.entity && v.id === pending.id,
        )?.version
      }
    }
    // Another tab wrote in between, or a delete's cascade bumped versions the
    // result does not name: either way the copy is behind the store.
    if (result.revision !== revision + 1 || batch.writes.some((w) => w.op === 'delete')) {
      this.#reloadWhenIdle = true
    }
    return this.#pump()
  }

  async #idle(): Promise<void> {
    if (this.#reloadWhenIdle) {
      this.#reloadWhenIdle = false
      await this.host.reload('stale')
    }
    this.host.status('idle')
    this.#settle()
  }

  /** The change can't be stored: drop everything and reload. */
  async #lose(reason: Exclude<ReloadReason, 'stale'>): Promise<void> {
    this.#pending.clear()
    this.#prebuilt = []
    this.#held = null
    this.#reloadWhenIdle = false
    await this.host.reload(reason)
    this.host.status('idle')
    this.#settle()
  }
}
