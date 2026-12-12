// A thin promise wrapper over IndexedDB (ADR 0003 §1): open the database, and
// run one transaction whose work is a chain of awaited requests. Nothing more.

/** Every object store of `fmsp-local` (ADR 0003 §2). */
export const STORES = ['saves', 'snapshots', 'backups', 'meta'] as const
export type StoreName = (typeof STORES)[number]

/**
 * The IndexedDB database version. It changes only when the store layout
 * changes, never for the data's shape, which is `schema_version`'s job.
 */
const DB_VERSION = 1

export function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = factory.open(name, DB_VERSION)
    } catch (error) {
      reject(error)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      // Only a fresh database upgrades while DB_VERSION is 1. A later layout
      // change adds its own steps here, keyed on the event's `oldVersion`.
      for (const store of STORES) {
        db.createObjectStore(store)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error(`opening ${name} is blocked by another connection`))
  })
}

export function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/**
 * Run `work` in one transaction and resolve with its value once the
 * transaction **commits**. Anything `work` throws aborts the transaction, so
 * nothing it wrote is kept, and the promise rejects with that error. A
 * transaction the browser aborts — a `QuotaExceededError` — rejects with the
 * transaction's own error.
 *
 * `work` must only await requests on `tx`: awaiting anything else lets the
 * transaction auto-commit before `work` is done. That rejects too, rather
 * than resolving with a value `work` never returned.
 */
export function transact<T>(
  db: IDBDatabase,
  stores: readonly StoreName[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode)
    let finished: { value: T } | undefined
    let failure: { error: unknown } | undefined
    tx.oncomplete = () => {
      if (finished) {
        resolve(finished.value)
      } else {
        reject(new Error('the transaction committed before its work finished'))
      }
    }
    tx.onabort = () => reject(failure ? failure.error : tx.error)
    work(tx).then(
      (value) => {
        finished = { value }
      },
      (error: unknown) => {
        failure = { error }
        try {
          tx.abort()
        } catch {
          // Already committed, so `oncomplete` has rejected: `work` awaited
          // something other than this transaction.
        }
      },
    )
  })
}
