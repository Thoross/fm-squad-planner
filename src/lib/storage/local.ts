// The local SaveStore: one save in IndexedDB, behaving exactly as the server
// does (ADR 0002 §2, ADR 0003). It sets and checks versions, keeps the
// revision, applies each batch atomically in one `readwrite` transaction,
// re-validates with Groups A and B, replays an applied batch key, and stores
// or consumes the snapshot in the batch's own transaction.
//
// A plain `.ts` module: it never imports Svelte, never mints ids, and treats
// what it is given as immutable.
import {
  StorageError,
  bundleLookup,
  checkBatchVersions,
  isStorageError,
  validateBatch,
  validateSave,
  validateSaveAfterBatch,
  type Batch,
  type BatchResult,
  type DeleteSaveResult,
  type LoadedSave,
  type Rejection,
  type Revision,
  type SaveBundle,
  type SaveStore,
  type SaveSummary,
  type Snapshot,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { applyBatchToBundle } from './local/apply'
import { openDatabase, request, transact } from './local/idb'
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  migrate,
  type MigrationChain,
} from './local/migrations'
import { APPLIED_BATCH_WINDOW, type AppliedBatch, type StoredSave } from './local/stored'

/** The local database's name (ADR 0003 §2). */
export const LOCAL_DB_NAME = 'fmsp-local'

/** `meta` keys this store reads or clears. */
export const META_KEYS = {
  activeSave: 'active-save',
  pendingUpload: 'pending-upload',
} as const

export interface LocalStoreOptions {
  /** The database name. Tests use a fresh one each. */
  readonly name?: string
  /** The migration chain. Tests inject one with steps; the app uses the shipped chain. */
  readonly migrations?: MigrationChain
  readonly indexedDB?: IDBFactory
}

export interface LocalStore extends SaveStore {
  /** Close the connection. Further calls fail with `unavailable`. */
  close(): void
}

/**
 * Open the local store. If IndexedDB cannot be opened at all — site data
 * blocked — it rejects with `unavailable`, which boot shows as the blocking
 * screen (ADR 0003 §5). There is no memory-only fallback.
 */
export async function openLocalStore(options: LocalStoreOptions = {}): Promise<LocalStore> {
  const name = options.name ?? LOCAL_DB_NAME
  const chain = options.migrations ?? MIGRATIONS
  const factory = options.indexedDB ?? globalThis.indexedDB
  if (factory === undefined) {
    throw new StorageError('unavailable', 'IndexedDB is not available')
  }
  let db: IDBDatabase
  try {
    db = await openDatabase(factory, name)
  } catch (cause) {
    throw new StorageError('unavailable', 'IndexedDB could not be opened', { cause })
  }
  return new Local(db, chain)
}

class Local implements LocalStore {
  constructor(
    private readonly db: IDBDatabase,
    private readonly chain: MigrationChain,
  ) {}

  close(): void {
    this.db.close()
  }

  listSaves(): Promise<SaveSummary[]> {
    return guard(() =>
      transact(this.db, ['saves', 'meta'], 'readonly', async (tx) => {
        const records = (await request(tx.objectStore('saves').getAll())) as unknown[]
        const active = await request(tx.objectStore('meta').get(META_KEYS.activeSave))
        return records.map((record) => {
          const { save } = this.readStored(record).document
          return {
            id: save.id,
            manager_name: save.manager_name,
            save_type: save.save_type,
            game_label: save.game_label,
            is_active: save.id === active,
          }
        })
      }),
    )
  }

  /**
   * The whole graph and its revision. A document at an older `schema_version`
   * is migrated here, lazily, and the original kept as the one backup, in the
   * same transaction as the read (ADR 0003 §3). A missing save rejects with
   * `unavailable`: no kind fits it better.
   */
  loadSave(saveId: string): Promise<LoadedSave> {
    return guard(async () => {
      const stored = await withQuotaRelief(this.db, (keepBackup) =>
        transact(this.db, ['saves', 'backups'], 'readwrite', async (tx) => {
          const record = (await request(tx.objectStore('saves').get(saveId))) as unknown
          if (record === undefined) {
            throw new StorageError('unavailable', `no local save ${saveId}`)
          }
          return this.migrateInTransaction(tx, saveId, record, keepBackup)
        }),
      )
      return { revision: stored.revision, document: structuredClone(stored.document) }
    })
  }

  createSave(document: SaveBundle, batchId: string): Promise<BatchResult> {
    return guard(async () => {
      const checked = validateSave(document)
      if (!checked.ok) {
        return invalid(batchId, checked.rejections)
      }
      const now = new Date().toISOString()
      const { bundle, versions } = stampForCreate(checked.value, now)
      const saveId = bundle.save.id

      return withQuotaRelief(this.db, () =>
        transact(this.db, ['saves', 'meta'], 'readwrite', async (tx) => {
          const saves = tx.objectStore('saves')
          const existing = (await request(saves.get(saveId))) as unknown
          if (existing !== undefined) {
            const stored = this.readStored(existing)
            const replay = replayOf(stored, batchId)
            if (replay) {
              return replay
            }
            return {
              outcome: 'conflict',
              batch_id: batchId,
              revision: stored.revision,
              rows: [
                {
                  reason: 'stale',
                  entity: 'save',
                  id: saveId,
                  current: stored.document.save,
                },
              ],
            } satisfies BatchResult
          }
          const result: BatchResult = {
            outcome: 'applied',
            batch_id: batchId,
            revision: 0,
            versions,
          }
          const stored: StoredSave = {
            schema_version: CURRENT_SCHEMA_VERSION,
            revision: 0,
            document: bundle,
            applied_batches: [{ batch_id: batchId, result }],
          }
          saves.put(stored, saveId)
          tx.objectStore('meta').put(saveId, META_KEYS.activeSave)
          return result
        }),
      )
    })
  }

  /**
   * Conditional on the caller's revision. Removes the document, its snapshot,
   * its backup, the active entry and a `pending-upload` naming it, in one
   * transaction (ADR 0003 §9, amended by ADR 0010).
   */
  deleteSave(saveId: string, revision: Revision): Promise<DeleteSaveResult> {
    return guard(() =>
      transact(
        this.db,
        ['saves', 'snapshots', 'backups', 'meta'],
        'readwrite',
        async (tx): Promise<DeleteSaveResult> => {
          const record = (await request(tx.objectStore('saves').get(saveId))) as unknown
          if (record !== undefined) {
            const stored = this.readStored(record)
            if (stored.revision !== revision) {
              return { outcome: 'conflict', revision: stored.revision }
            }
          }
          tx.objectStore('saves').delete(saveId)
          tx.objectStore('snapshots').delete(saveId)
          tx.objectStore('backups').delete(saveId)
          const meta = tx.objectStore('meta')
          if ((await request(meta.get(META_KEYS.activeSave))) === saveId) {
            meta.delete(META_KEYS.activeSave)
          }
          const pending = (await request(meta.get(META_KEYS.pendingUpload))) as
            { save_id?: unknown } | undefined
          if (pending?.save_id === saveId) {
            meta.delete(META_KEYS.pendingUpload)
          }
          return { outcome: 'deleted' }
        },
      ),
    )
  }

  setActiveSave(saveId: string): Promise<void> {
    return guard(() =>
      transact(this.db, ['meta'], 'readwrite', async (tx) => {
        await request(tx.objectStore('meta').put(saveId, META_KEYS.activeSave))
      }),
    )
  }

  isCurrent(saveId: string, revision: Revision): Promise<boolean> {
    return guard(async () => {
      const record = await transact(this.db, ['saves'], 'readonly', (tx) =>
        request(tx.objectStore('saves').get(saveId)),
      )
      if (record === undefined) {
        return false
      }
      return this.readStored(record).revision === revision
    })
  }

  applyBatch(saveId: string, input: Batch): Promise<BatchResult> {
    return guard(async () => {
      const parsed = validateBatch(input)
      if (!parsed.ok) {
        return invalid(input.batch_id, parsed.rejections)
      }
      const batch = parsed.value
      const now = new Date().toISOString()

      return withQuotaRelief(this.db, (keepBackup) =>
        transact(this.db, ['saves', 'snapshots', 'backups'], 'readwrite', async (tx) => {
          const saves = tx.objectStore('saves')
          const snapshots = tx.objectStore('snapshots')
          const record = (await request(saves.get(saveId))) as unknown
          if (record === undefined) {
            return {
              outcome: 'conflict',
              batch_id: batch.batch_id,
              revision: 0,
              rows: [{ reason: 'gone', entity: 'save', id: saveId }],
            } satisfies BatchResult
          }
          const stored = await this.migrateInTransaction(tx, saveId, record, keepBackup)

          const replay = replayOf(stored, batch.batch_id)
          if (replay) {
            return replay
          }

          const check = checkBatchVersions(batch, bundleLookup(stored.document))
          if (!check.ok) {
            return {
              outcome: 'conflict',
              batch_id: batch.batch_id,
              revision: stored.revision,
              rows: check.rows,
            } satisfies BatchResult
          }

          const existing = ((await request(snapshots.get(saveId))) as Snapshot | undefined) ?? null
          const after = applyBatchToBundle(stored.document, batch, check.versions, now)
          const rejections = [
            ...validateSaveAfterBatch(batch, after),
            ...mootSnapshotRejections(batch, existing),
          ]
          if (rejections.length > 0) {
            return invalid(batch.batch_id, rejections)
          }

          const result: BatchResult = {
            outcome: 'applied',
            batch_id: batch.batch_id,
            revision: stored.revision + 1,
            versions: check.versions,
          }
          const next: StoredSave = {
            ...stored,
            revision: result.revision,
            document: after,
            applied_batches: remember(stored.applied_batches, {
              batch_id: batch.batch_id,
              result,
            }),
          }
          saves.put(next, saveId)
          if (batch.snapshot !== undefined) {
            snapshots.put(batch.snapshot, saveId)
          }
          if (batch.consume_snapshot === true) {
            snapshots.delete(saveId)
          }
          return result
        }),
      )
    })
  }

  getSnapshot(saveId: string): Promise<Snapshot | null> {
    return guard(async () => {
      const snapshot = await transact(this.db, ['snapshots'], 'readonly', (tx) =>
        request(tx.objectStore('snapshots').get(saveId)),
      )
      return (snapshot as Snapshot | undefined) ?? null
    })
  }

  /**
   * A stored record as this build reads it, migrated in memory only. A record
   * newer than the code rejects with `outdated` (inside `migrate`).
   */
  private readStored(record: unknown): StoredSave {
    return migrate(record, this.chain).stored
  }

  /**
   * Inside a write: bring the record up to date and write it, with the
   * original as the one backup in the same transaction (ADR 0003 §3). After
   * the quota path has freed the backups, `keepBackup` is false, so the retry
   * does not write back what it just dropped (ADR 0003 §6).
   */
  private async migrateInTransaction(
    tx: IDBTransaction,
    saveId: string,
    record: unknown,
    keepBackup: boolean,
  ): Promise<StoredSave> {
    const outcome = migrate(record, this.chain)
    if (outcome.migrated) {
      tx.objectStore('saves').put(outcome.stored, saveId)
      if (keepBackup) {
        await request(tx.objectStore('backups').put(record, saveId))
      }
    }
    return outcome.stored
  }
}

function invalid(batchId: string, rejections: readonly Rejection[]): BatchResult {
  return { outcome: 'invalid', batch_id: batchId, rejections }
}

function replayOf(stored: StoredSave, batchId: string): BatchResult | undefined {
  return stored.applied_batches.find((applied) => applied.batch_id === batchId)?.result
}

function remember(applied: readonly AppliedBatch[], entry: AppliedBatch): AppliedBatch[] {
  return [...applied, entry].slice(-APPLIED_BATCH_WINDOW)
}

/**
 * A batch that deletes the snapshot's club or its created season must also
 * consume it, so no Undo that can only fail is left behind (client ADR 0004
 * §6, made a Group B rule by server ADR 0021 §3).
 *
 * TODO(shared): server ADR 0021 puts this rule in the shared package's Group
 * B so the two stores cannot drift, but 0.5.0 does not ship it yet. Delete
 * this and call the package's rule once a release carries it.
 */
function mootSnapshotRejections(batch: Batch, snapshot: Snapshot | null): Rejection[] {
  if (snapshot === null || batch.consume_snapshot === true) {
    return []
  }
  const deletesIt = batch.writes.some(
    (write) =>
      write.op === 'delete' &&
      ((write.entity === 'club' && write.id === snapshot.club_id) ||
        (write.entity === 'season' && write.id === snapshot.created_season_id)),
  )
  if (!deletesIt) {
    return []
  }
  return [
    {
      entity: 'snapshot',
      id: null,
      label: null,
      index: null,
      rule: 'dangling_pointer',
      path: [],
      message:
        'This change removes what the Advance Season undo needs, so it must also drop the undo.',
    },
  ]
}

/** Every row of a new save at version 1, with the authority's timestamps. */
function stampForCreate(
  bundle: SaveBundle,
  now: string,
): { bundle: SaveBundle; versions: WrittenVersion[] } {
  const versions: WrittenVersion[] = []
  const stamp = <T extends { id: string }>(entity: WrittenVersion['entity'], row: T): T => {
    versions.push({ entity, id: row.id, version: 1 })
    return { ...row, version: 1, created_at: now, updated_at: now }
  }
  const stamped: SaveBundle = {
    ...bundle,
    save: stamp('save', bundle.save),
    clubs: bundle.clubs.map((r) => stamp('club', r)),
    seasons: bundle.seasons.map((r) => stamp('season', r)),
    players: bundle.players.map((r) => stamp('player', r)),
    formations: bundle.formations.map((r) => stamp('formation', r)),
    formation_positions: bundle.formation_positions.map((r) => stamp('formation_position', r)),
    depth_slots: bundle.depth_slots.map((r) => stamp('depth_slot', r)),
    transfer_plans: bundle.transfer_plans.map((r) => stamp('transfer_plan', r)),
    transfer_plan_sales: bundle.transfer_plan_sales.map((r) => stamp('transfer_plan_sale', r)),
    transfer_plan_targets: bundle.transfer_plan_targets.map((r) =>
      stamp('transfer_plan_target', r),
    ),
  }
  return { bundle: structuredClone(stamped), versions }
}

function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'QuotaExceededError'
}

/**
 * Quota exceeded aborts the transaction, so nothing was written. Free the
 * migration backup — the silent safety net — and retry once; if there was no
 * backup, or the retry fails too, reject with `full`. The snapshot is never
 * dropped here: it backs a promise the UI has made (ADR 0003 §6).
 */
async function withQuotaRelief<T>(
  db: IDBDatabase,
  attempt: (keepBackup: boolean) => Promise<T>,
): Promise<T> {
  try {
    return await attempt(true)
  } catch (error) {
    if (!isQuotaError(error)) {
      throw error
    }
    if (!(await dropBackups(db))) {
      throw storageFull(error)
    }
    try {
      return await attempt(false)
    } catch (retryError) {
      throw isQuotaError(retryError) ? storageFull(retryError) : retryError
    }
  }
}

function storageFull(cause: unknown): StorageError {
  return new StorageError('full', 'browser storage is full', { cause })
}

/** Delete every migration backup. Resolves whether there was one to delete. */
function dropBackups(db: IDBDatabase): Promise<boolean> {
  return transact(db, ['backups'], 'readwrite', async (tx) => {
    const backups = tx.objectStore('backups')
    const count = await request(backups.count())
    if (count === 0) {
      return false
    }
    await request(backups.clear())
    return true
  })
}

/** Every failure reaches the caller as a `StorageError` of a mode-neutral kind. */
async function guard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (isStorageError(error)) {
      throw error
    }
    if (isQuotaError(error)) {
      throw storageFull(error)
    }
    throw new StorageError('unavailable', 'local storage failed', { cause: error })
  }
}
