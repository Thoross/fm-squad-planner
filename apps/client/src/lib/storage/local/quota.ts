import { StorageError } from '@thoross/fm-squad-planner-shared'
import { request, transact, type StoreName } from './idb'

export function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'QuotaExceededError'
}

/**
 * Quota exceeded aborts the transaction, so nothing was written. Free the
 * migration backup — the silent safety net — and retry once; if there was no
 * backup, or the retry fails too, reject with `full`. The snapshot is never
 * dropped here: it backs a promise the UI has made (ADR 0003 §6).
 */
export async function withQuotaRelief<T>(
  db: IDBDatabase,
  stores: readonly StoreName[],
  work: (tx: IDBTransaction, keepBackup: boolean) => Promise<T>,
): Promise<T> {
  const attempt = (keepBackup: boolean) =>
    transact(db, stores, 'readwrite', (tx) => work(tx, keepBackup))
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

export function storageFull(cause: unknown): StorageError {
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
