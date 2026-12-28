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
  type Batch,
  type BatchEntity,
  type BatchWrite,
  type CreatableEntity,
  type Revision,
  type SaveBundle,
  type SaveStore,
  type Snapshot,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { makesMoot } from '#lib/season/snapshot.ts'
import { rowIn, writeFor, type Edit } from './edits.ts'

export { applyEdits, checkEdits, rowIn, type Edit } from './edits.ts'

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
  /** `held` comes with why the batch could not be stored. */
  status(status: QueueStatus, error?: unknown): void
  /** The save's Advance Season undo record, as last stored. */
  snapshot(): Snapshot | null
  /** An applied batch stored a new undo record, or consumed it. */
  snapshotChanged(snapshot: Snapshot | null): void
}

type PendingWrite = {
  readonly entity: BatchEntity
  readonly id: string
  op: 'create' | 'update' | 'delete'
  /** A delete's base version, once known. */
  version?: number
  positions?: readonly string[]
}

const key = (entity: string, id: string) => `${entity}:${id}`

export class WriteQueue {
  readonly #pending = new Map<string, PendingWrite>()
  /** Advance Season and undo batches, built by the caller and sent unchanged, in order. */
  #prebuilt: Batch[] = []
  /** Every batch `send` was given, which counts as one change wherever it is waiting. */
  readonly #everPrebuilt = new WeakSet<Batch>()
  #inFlight: Batch | null = null
  #held: Batch | null = null
  #reloadWhenIdle = false
  #waiters: (() => void)[] = []
  /** From the first dispatch until the queue is idle, held or stopped. */
  #working = false
  #stopped = false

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
   * How many changes the store has not confirmed: distinct rows, with an
   * Advance Season or its undo as one (ADR 0010 §6).
   */
  get unsent(): number {
    const rows = new Set<string>()
    let whole = this.#prebuilt.length
    for (const batch of [this.#inFlight, this.#held]) {
      if (batch !== null && this.#everPrebuilt.has(batch)) {
        whole += 1
        continue
      }
      for (const write of batch?.writes ?? []) {
        rows.add(key(write.entity, write.op === 'delete' ? write.id : write.row.id))
      }
    }
    const doc = this.host.document()
    for (const [k, { op, entity, id }] of this.#pending) {
      // A row a later delete's cascade took is part of that delete.
      if (op === 'delete' || rowIn(doc, entity, id) !== undefined) {
        rows.add(k)
      }
    }
    return whole + rows.size
  }

  /**
   * Send a batch built above the queue — Advance Season or its undo (ADR 0004
   * §5) — as it is, after the batch in flight and ahead of any edit queued
   * later. The caller builds it once the queue has settled, so it carries the
   * versions the store holds, and has already applied it to the save.
   */
  send(batch: Batch): void {
    this.#everPrebuilt.add(batch)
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
    if (held === null || this.#stopped) {
      return
    }
    this.#held = null
    void this.#send(held)
  }

  /**
   * Send nothing more, because the save is being deleted or closed (ADR 0031
   * §2). Resolves once a batch already in flight is answered.
   */
  stop(): Promise<void> {
    this.#stopped = true
    return this.settled()
  }

  /** Carry on after a `stop`: the save is staying. */
  resume(): void {
    this.#stopped = false
    void this.#pump()
  }

  /** Resolves once the queue has nothing left to do: idle, held or stopped. */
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
    if (this.#stopped) {
      this.#settle()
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
      writes.push(writeFor(pending.entity, row, row, pending.positions))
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
      const kind = isStorageError(error) ? error.kind : undefined
      if (kind === 'full') {
        return this.#lose('full')
      }
      this.#held = batch
      this.host.status('held', error)
      if (kind === 'outdated') {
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
