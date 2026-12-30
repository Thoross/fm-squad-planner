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
  type Batch,
  type BatchResult,
  type ConflictRow,
  type DeleteSaveResult,
  type LoadedSave,
  type Revision,
  type SaveBundle,
  type SaveStore,
  type SaveSummary,
  type Snapshot,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { appliedBatch, invalidBatch, prepareBatch } from './local/batch'
import { openDatabase, request, transact } from './local/idb'
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  migrate,
  type MigrationChain,
} from './local/migrations'
import { isQuotaError, storageFull, withQuotaRelief } from './local/quota'
import type { StoredSave } from './local/stored'

/** The local database's name (ADR 0003 §2). */
export const LOCAL_DB_NAME = 'fmsp-local'

/** `meta` keys this store reads or clears. */
export const META_KEYS = {
  activeSave: 'active-save',
  pendingUpload: 'pending-upload',
  pendingWrites: 'pending-writes',
  uploadDeclined: (userId: string) => `upload-declined:${userId}`,
} as const

/** An upload whose outcome isn't known yet (ADR 0010 §5). All a retry needs to send the same document. */
export interface PendingUpload {
  readonly user_id: string
  /** The save's id in this browser. */
  readonly save_id: string
  readonly batch_id: string
  /** The local revision that was sent. */
  readonly revision: Revision
  /** The name it takes in the account (ADR 0031 §3). */
  readonly name: string
  /** The ids its rows take in the account, in the order `mintFreshIds` asks for them. */
  readonly fresh_ids: readonly string[]
}

/** Whether `pending` is this user's upload of this very revision of the save. */
export const isUploadOf = (
  pending: PendingUpload | null | undefined,
  upload: Pick<PendingUpload, 'user_id' | 'save_id' | 'revision'>,
): pending is PendingUpload =>
  pending?.user_id === upload.user_id &&
  pending.save_id === upload.save_id &&
  pending.revision === upload.revision

/** What a queue has not sent, in the order it goes (ADR 0025 §4). */
export interface UnsentWrites {
  /** Sent, with no answer that it landed. It goes again unchanged, so its key is the same. */
  readonly in_flight: Batch | null
  /** Built whole, such as an Advance Season, and sent unchanged. */
  readonly waiting: readonly Batch[]
  /**
   * Row changes, each at the version it was made over. A row an earlier batch
   * here writes takes the version that batch returns.
   */
  readonly queued: readonly Batch[]
}

/** One session's unsent changes to one save, until its user is back (ADR 0025 §4). */
export interface PendingWrites extends UnsentWrites {
  readonly id: string
  readonly user_id: string
  readonly save_id: string
  readonly save_name: string
}

export interface LocalStoreOptions {
  /** The database name. Tests use a fresh one each. */
  readonly name?: string
  /** The migration chain. Tests inject one with steps; the app uses the shipped chain. */
  readonly migrations?: MigrationChain
  readonly indexedDB?: IDBFactory
}

export interface LocalStore extends SaveStore {
  pendingUpload(): Promise<PendingUpload | null>
  /**
   * Keeps `pending`, unless another tab has kept one for the same upload since
   * the caller looked. Returns the one kept, so both tabs send the same thing.
   */
  keepPendingUpload(pending: PendingUpload): Promise<PendingUpload>
  clearPendingUpload(): Promise<void>
  /** Every user's stashes, oldest first. */
  pendingWrites(): Promise<PendingWrites[]>
  /** Adds `stash`, or puts it in place of the one with its id. */
  keepPendingWrites(stash: PendingWrites): Promise<void>
  dropPendingWrites(ids: readonly string[]): Promise<void>
  /** Whether this user chose to keep a save in this browser (ADR 0010 §2). */
  uploadDeclined(userId: string): Promise<boolean>
  declineUpload(userId: string): Promise<void>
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
          const { edited_at, document } = this.readStored(record)
          const { save } = document
          const club = document.clubs.find((c) => c.id === save.active_club_id)
          const season = document.seasons.find((s) => s.id === club?.active_season_id)
          return {
            id: save.id,
            name: save.name,
            manager_name: save.manager_name,
            save_type: save.save_type,
            game_label: save.game_label,
            edited_at,
            club_name: club?.name ?? null,
            season_label: season?.label ?? null,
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
      const stored = await withQuotaRelief(
        this.db,
        ['saves', 'backups'],
        async (tx, keepBackup) => {
          const record = (await request(tx.objectStore('saves').get(saveId))) as unknown
          if (record === undefined) {
            throw new StorageError('unavailable', `no local save ${saveId}`)
          }
          return this.migrateInTransaction(tx, saveId, record, keepBackup)
        },
      )
      return { revision: stored.revision, document: structuredClone(stored.document) }
    })
  }

  createSave(document: SaveBundle, batchId: string): Promise<BatchResult> {
    return guard(async () => {
      const checked = validateSave(document)
      if (!checked.ok) {
        return invalidBatch(batchId, checked.rejections)
      }
      const now = new Date().toISOString()
      const { bundle, versions } = stampForCreate(checked.value, now)
      const saveId = bundle.save.id

      return withQuotaRelief(this.db, ['saves', 'meta'], async (tx) => {
        const saves = tx.objectStore('saves')
        const existing = (await request(saves.get(saveId))) as unknown
        if (existing !== undefined) {
          const stored = this.readStored(existing)
          const replay = replayOf(stored, batchId)
          if (replay) {
            return replay
          }
          return batchConflict(batchId, stored.revision, [
            { reason: 'stale', entity: 'save', id: saveId, current: stored.document.save },
          ])
        }
        const result = appliedBatch(batchId, 0, versions)
        const stored: StoredSave = {
          schema_version: CURRENT_SCHEMA_VERSION,
          revision: 0,
          edited_at: now,
          document: bundle,
          applied_batches: [{ batch_id: batchId, result }],
        }
        saves.put(stored, saveId)
        tx.objectStore('meta').put(saveId, META_KEYS.activeSave)
        return result
      })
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
            | { save_id?: unknown }
            | undefined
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
        return invalidBatch(input.batch_id, parsed.rejections)
      }
      const batch = parsed.value
      const now = new Date().toISOString()

      return withQuotaRelief(this.db, ['saves', 'snapshots', 'backups'], async (tx, keepBackup) => {
        const saves = tx.objectStore('saves')
        const snapshots = tx.objectStore('snapshots')
        const record = (await request(saves.get(saveId))) as unknown
        if (record === undefined) {
          return batchConflict(batch.batch_id, 0, [{ reason: 'gone', entity: 'save', id: saveId }])
        }
        const stored = await this.migrateInTransaction(tx, saveId, record, keepBackup)

        const replay = replayOf(stored, batch.batch_id)
        if (replay) {
          return replay
        }

        const check = checkBatchVersions(batch, bundleLookup(stored.document))
        if (!check.ok) {
          return batchConflict(batch.batch_id, stored.revision, check.rows)
        }

        const existing = ((await request(snapshots.get(saveId))) as Snapshot | undefined) ?? null
        const prepared = prepareBatch(stored, batch, check.versions, existing, now)
        if (!prepared.ok) {
          return prepared.result
        }

        saves.put(prepared.next, saveId)
        if (batch.snapshot !== undefined) {
          snapshots.put(batch.snapshot, saveId)
        } else if (batch.consume_snapshot === true) {
          snapshots.delete(saveId)
        }
        return prepared.result
      })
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

  async pendingUpload(): Promise<PendingUpload | null> {
    return ((await this.readMeta(META_KEYS.pendingUpload)) as PendingUpload | undefined) ?? null
  }

  keepPendingUpload(pending: PendingUpload): Promise<PendingUpload> {
    return guard(() =>
      withQuotaRelief(this.db, ['meta'], async (tx) => {
        const meta = tx.objectStore('meta')
        const kept = (await request(meta.get(META_KEYS.pendingUpload))) as PendingUpload | undefined
        if (isUploadOf(kept, pending)) {
          return kept
        }
        await request(meta.put(pending, META_KEYS.pendingUpload))
        return pending
      }),
    )
  }

  clearPendingUpload(): Promise<void> {
    return this.writeMeta((meta) => meta.delete(META_KEYS.pendingUpload))
  }

  async pendingWrites(): Promise<PendingWrites[]> {
    return ((await this.readMeta(META_KEYS.pendingWrites)) as PendingWrites[] | undefined) ?? []
  }

  keepPendingWrites(stash: PendingWrites): Promise<void> {
    return this.changePendingWrites((kept) =>
      kept.some(({ id }) => id === stash.id)
        ? kept.map((other) => (other.id === stash.id ? stash : other))
        : [...kept, stash],
    )
  }

  dropPendingWrites(ids: readonly string[]): Promise<void> {
    return this.changePendingWrites((kept) => kept.filter(({ id }) => !ids.includes(id)))
  }

  /** Read and written in one transaction, so two tabs can't lose each other's stash. */
  private changePendingWrites(change: (kept: PendingWrites[]) => PendingWrites[]): Promise<void> {
    return guard(() =>
      withQuotaRelief(this.db, ['meta'], async (tx) => {
        const meta = tx.objectStore('meta')
        const kept = (await request(meta.get(META_KEYS.pendingWrites))) as
          | PendingWrites[]
          | undefined
        await request(meta.put(change(kept ?? []), META_KEYS.pendingWrites))
      }),
    )
  }

  async uploadDeclined(userId: string): Promise<boolean> {
    return (await this.readMeta(META_KEYS.uploadDeclined(userId))) === true
  }

  declineUpload(userId: string): Promise<void> {
    return this.writeMeta((meta) => meta.put(true, META_KEYS.uploadDeclined(userId)))
  }

  private readMeta(key: string): Promise<unknown> {
    return guard(() =>
      transact(this.db, ['meta'], 'readonly', (tx) => request(tx.objectStore('meta').get(key))),
    )
  }

  private writeMeta(write: (meta: IDBObjectStore) => IDBRequest): Promise<void> {
    return guard(() =>
      withQuotaRelief(this.db, ['meta'], async (tx) => {
        await request(write(tx.objectStore('meta')))
      }),
    )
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

function batchConflict(
  batchId: string,
  revision: Revision,
  rows: readonly ConflictRow[],
): BatchResult {
  return { outcome: 'conflict', batch_id: batchId, revision, rows }
}

function replayOf(stored: StoredSave, batchId: string): BatchResult | undefined {
  return stored.applied_batches.find((applied) => applied.batch_id === batchId)?.result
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
