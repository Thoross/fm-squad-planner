// The promise wrapper over IndexedDB, against the real thing in Chromium: how a
// transaction settles when its work succeeds, when the work fails, when the
// browser aborts it, and when the work outlives it.
import { describe, expect, it } from 'vite-plus/test'
import { openDatabase, request, transact } from '#lib/storage/local/idb.ts'

async function freshDatabase(): Promise<IDBDatabase> {
  return openDatabase(indexedDB, `fmsp-idb-test-${crypto.randomUUID()}`)
}

async function databaseWithTakenKey(): Promise<IDBDatabase> {
  const db = await freshDatabase()
  await transact(db, ['meta'], 'readwrite', (tx) =>
    request(tx.objectStore('meta').add('a', 'taken')),
  )
  return db
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a rejection')
}

function read(db: IDBDatabase, key: string): Promise<unknown> {
  return transact(db, ['meta'], 'readonly', (tx) => request(tx.objectStore('meta').get(key)))
}

describe('transact', () => {
  it('resolves with what the work returns, once the transaction commits', async () => {
    const db = await freshDatabase()

    const value = await transact(db, ['meta'], 'readwrite', async (tx) => {
      await request(tx.objectStore('meta').put('kept', 'key'))
      return 'done'
    })

    expect(value).toBe('done')
    expect(await read(db, 'key')).toBe('kept')
    db.close()
  })

  it("rejects with a failed request's error, keeping nothing the transaction wrote", async () => {
    const db = await databaseWithTakenKey()

    const error = await rejectionOf(
      transact(db, ['meta'], 'readwrite', async (tx) => {
        tx.objectStore('meta').put('discarded', 'other')
        await request(tx.objectStore('meta').add('b', 'taken'))
      }),
    )

    expect(error).toMatchObject({ name: 'ConstraintError' })
    expect(await read(db, 'other')).toBeUndefined()
    db.close()
  })

  it("rejects with the transaction's own error when the browser aborts it after the work is done", async () => {
    const db = await databaseWithTakenKey()

    const error = await rejectionOf(
      transact(db, ['meta'], 'readwrite', async (tx) => {
        // Not awaited: the work finishes first, then the request fails and
        // the browser aborts the transaction, as it does over quota.
        tx.objectStore('meta').add('b', 'taken')
        return 'done'
      }),
    )

    expect(error).toMatchObject({ name: 'ConstraintError' })
    db.close()
  })

  it('rejects when the work awaits something else and the transaction commits under it', async () => {
    const db = await freshDatabase()

    const error = await rejectionOf(
      transact(db, ['meta'], 'readwrite', async (tx) => {
        tx.objectStore('meta').put('early', 'key')
        await new Promise((resolve) => setTimeout(resolve, 50))
        throw new Error('too late to abort')
      }),
    )

    expect(error).toEqual(new Error('the transaction committed before its work finished'))
    expect(await read(db, 'key')).toBe('early')
    db.close()
  })
})
