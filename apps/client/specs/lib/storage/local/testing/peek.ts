// Test-only access to stores the SaveStore interface deliberately hides: the
// migration backup is a silent safety net with no UI (ADR 0003 §3), and
// `meta` entries such as `pending-upload` are written by other modules. The
// local store's own specs use this to see what the interface cannot show.
import { openDatabase, request, transact, type StoreName } from '#lib/storage/local/idb.ts'

export async function peek(name: string, store: StoreName, key: string): Promise<unknown> {
  const db = await openDatabase(indexedDB, name)
  try {
    return await transact(db, [store], 'readonly', (tx) => request(tx.objectStore(store).get(key)))
  } finally {
    db.close()
  }
}

export async function poke(
  name: string,
  store: StoreName,
  key: string,
  value: unknown,
): Promise<void> {
  const db = await openDatabase(indexedDB, name)
  try {
    await transact(db, [store], 'readwrite', async (tx) => {
      await request(tx.objectStore(store).put(value, key))
    })
  } finally {
    db.close()
  }
}
