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
  type ConflictRow,
  type CreatableEntity,
  type Revision,
  type SaveBundle,
  type SaveStore,
  type Snapshot,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { makesMoot } from '#lib/season/snapshot.ts'
import type { UnsentWrites } from '#lib/storage/local.ts'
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
  /**
   * Reload the whole save; nothing is queued by then. `replaying` when what was
   * lost is a stash, which may be several changes.
   */
  reload(reason: ReloadReason, replaying: boolean): Promise<void>
  /** Every batch of the replay has been answered, or one was refused and the rest dropped. */
  replayed(): Promise<void>
  /** The stored save is newer than this code. */
  outdated(): void
  /** `held` comes with why the batch could not be stored. */
  status(status: QueueStatus, error?: unknown): void
  /** The save's Advance Season undo record, as last stored. */
  snapshot(): Snapshot | null
  /** An applied batch stored a new undo record, or consumed it. */
  snapshotChanged(snapshot: Snapshot | null): void
}

type QueuedRow = {
  readonly entity: BatchEntity
  readonly id: string
  op: 'create' | 'update' | 'delete'
  /** A delete's base version, once known. */
  version?: number
  positions?: readonly string[]
}

/** A stash on its way out (ADR 0025 §4). Its batches go ahead of anything made since. */
type Replay = {
  readonly fixed: Batch[]
  readonly queued: Batch[]
  /** What its batches have written so far. */
  readonly versions: Map<string, number>
}

const key = (entity: string, id: string) => `${entity}:${id}`

/** Whether what a batch conflicted with is that its save no longer exists. */
const isGone = (rows: readonly ConflictRow[]) =>
  rows.some((row) => row.reason === 'gone' && row.entity === 'save')

const rowId = (write: BatchWrite) => (write.op === 'delete' ? write.id : write.row.id)

/** `batch` over the versions earlier batches returned, or its own edit would look like a conflict. */
const rebased = (batch: Batch, versions: ReadonlyMap<string, number>): Batch => ({
  ...batch,
  writes: batch.writes.map((write) => {
    const version = versions.get(key(write.entity, rowId(write)))
    if (version === undefined) {
      return write
    }
    return write.op === 'delete'
      ? { ...write, version }
      : ({ ...write, op: 'update', row: { ...write.row, version } } as BatchWrite)
  }),
})

/**
 * Row changes as one batch. One that makes the undo moot drops it too, so no
 * Undo that can only fail is offered.
 */
const asBatch = (writes: BatchWrite[], undo: Snapshot | null): Batch => ({
  batch_id: crypto.randomUUID(),
  writes,
  ...(makesMoot(writes, undo) ? { consume_snapshot: true as const } : {}),
})

export class WriteQueue {
  readonly #pending = new Map<string, QueuedRow>()
  /** Advance Season and undo batches, built by the caller and sent unchanged, in order. */
  #prebuilt: Batch[] = []
  /** Every batch `send` was given, which counts as one change wherever it is waiting. */
  readonly #everPrebuilt = new WeakSet<Batch>()
  #inFlight: Batch | null = null
  #held: Batch | null = null
  #replay: Replay | null = null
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
      this.#replay !== null ||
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
    const { fixed = [], queued = [] } = this.#replay ?? {}
    for (const batch of [this.#inFlight, this.#held, ...fixed, ...queued]) {
      if (batch !== null && this.#everPrebuilt.has(batch)) {
        whole += 1
        continue
      }
      for (const write of batch?.writes ?? []) {
        rows.add(key(write.entity, rowId(write)))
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

  /**
   * What the store has not confirmed, to keep past the end of the session (ADR
   * 0025 §4), or null. The queue is left as it is.
   */
  unsentWrites(): UnsentWrites | null {
    if (!this.busy) {
      return null
    }
    const in_flight = this.#inFlight ?? this.#held
    const replay = this.#replay
    const ahead = replay === null ? [] : replay.queued.map((b) => rebased(b, replay.versions))
    // Behind a replay's row changes, a whole batch keeps its place among them.
    const waiting = replay === null ? this.#prebuilt : replay.fixed
    const queued = replay === null ? [] : [...ahead, ...this.#prebuilt]
    // A delete with no version yet is of a row whose create is ahead of it.
    const writes = this.#writes(1)
    if (writes.length > 0) {
      const undo = [in_flight, ...waiting, ...queued].findLast((b) => b?.snapshot !== undefined)
      queued.push(asBatch(writes, undo?.snapshot ?? this.host.snapshot()))
    }
    return { in_flight, waiting: [...waiting], queued }
  }

  /**
   * Send a stash, ahead of any edit made from now on. The queue must be idle,
   * and the host has already applied what it can of it. The save is reloaded
   * after it, since the host's copy was a guess at what the store holds.
   */
  replay({ in_flight, waiting, queued }: UnsentWrites): void {
    // An Advance Season or its undo is one change, and only those carry these.
    const whole = in_flight?.snapshot !== undefined || in_flight?.consume_snapshot === true
    for (const batch of [...(whole ? [in_flight] : []), ...waiting]) {
      this.#everPrebuilt.add(batch)
    }
    this.#replay = {
      fixed: [...(in_flight === null ? [] : [in_flight]), ...waiting],
      queued: [...queued],
      versions: new Map(),
    }
    this.#reloadWhenIdle = true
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
    const batch = this.#nextReplayed() ?? this.#prebuilt.shift() ?? this.#build()
    if (batch === null) {
      return this.#idle()
    }
    return this.#send(batch)
  }

  #nextReplayed(): Batch | undefined {
    const replay = this.#replay
    const next = replay?.fixed.shift()
    if (replay === null || next !== undefined) {
      return next
    }
    const queued = replay.queued.shift()
    return queued && rebased(queued, replay.versions)
  }

  /** The next batch, built now from the save as the host holds it. */
  #build(): Batch | null {
    const writes = this.#writes()
    this.#pending.clear()
    return writes.length === 0 ? null : asBatch(writes, this.host.snapshot())
  }

  /** The queued rows as the host holds them. `unstored` is the version of a row with none yet. */
  #writes(unstored?: number): BatchWrite[] {
    const doc = this.host.document()
    const writes: BatchWrite[] = []
    for (const pending of this.#pending.values()) {
      if (pending.op === 'delete') {
        const version = pending.version ?? unstored
        if (version !== undefined) {
          writes.push({
            op: 'delete',
            entity: pending.entity as CreatableEntity,
            id: pending.id,
            version,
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
    return writes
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
      const kind = isStorageError(error) ? error.kind : undefined
      if (kind === 'full') {
        return this.#lose('full')
      }
      if (this.#replay !== null && kind === undefined) {
        // Refused as malformed: kept, it would hold up this save at every visit.
        return this.#lose('invalid')
      }
      this.#inFlight = null
      this.#held = batch
      this.host.status('held', error)
      if (kind === 'outdated') {
        // Nothing is dropped: a newer build may still store it.
        this.host.outdated()
      }
      this.#settle()
      return
    }
    if (this.#replay !== null && result.outcome === 'conflict' && isGone(result.rows)) {
      // The reload finds out, and says so. Until it can, the stash stays.
      return this.#lose('stale')
    }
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
      if (pending.op === 'delete') {
        // The row's own change was ahead of it, so its version has moved on.
        const written = result.versions.find(
          (v) => v.entity === pending.entity && v.id === pending.id,
        )
        pending.version = written?.version ?? pending.version
      }
    }
    // Another tab wrote in between, or a delete's cascade bumped versions the
    // result does not name: either way the copy is behind the store.
    if (result.revision !== revision + 1 || batch.writes.some((w) => w.op === 'delete')) {
      this.#reloadWhenIdle = true
    }
    if (this.#replay !== null) {
      await this.#answered(this.#replay, result.versions)
    }
    this.#inFlight = null
    return this.#pump()
  }

  /** The batch stays in flight until the host has dropped the stash, so nothing overtakes that. */
  async #answered(replay: Replay, versions: readonly WrittenVersion[]): Promise<void> {
    for (const { entity, id, version } of versions) {
      replay.versions.set(key(entity, id), version)
    }
    if (replay.fixed.length === 0 && replay.queued.length === 0) {
      await this.host.replayed()
      this.#replay = null
    }
  }

  async #idle(): Promise<void> {
    if (this.#reloadWhenIdle) {
      this.#reloadWhenIdle = false
      await this.host.reload('stale', false)
    }
    this.host.status('idle')
    this.#settle()
  }

  /** The change can't be stored: drop everything and reload. `stale` leaves the stash be. */
  async #lose(reason: ReloadReason): Promise<void> {
    const replaying = this.#replay !== null && reason !== 'stale'
    if (replaying) {
      await this.host.replayed()
    }
    this.#replay = null
    this.#inFlight = null
    this.#pending.clear()
    this.#prebuilt = []
    this.#held = null
    this.#reloadWhenIdle = false
    await this.host.reload(reason, replaying)
    this.host.status('idle')
    this.#settle()
  }
}
