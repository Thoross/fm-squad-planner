// Test-only: a real IndexedDB whose writes to one store can be made to fail,
// by default with the browser's `QuotaExceededError`. Chromium offers no way to lower an
// origin's quota from a test (the DevTools override is ignored), so the
// failure is injected at the browser boundary and everything else is real.

export interface QuotaFault {
  /** The real `indexedDB`, wrapped. Pass it to `openLocalStore`. */
  readonly factory: IDBFactory
  /**
   * Make the next `times` writes to `store` fail, as over quota unless `name`
   * names another `DOMException`. `Infinity` for every write. Calls queue up,
   * so the writes fail in the order they were asked for.
   */
  failWrites(store: string, times: number, name?: string): void
}

export function quotaFault(real: IDBFactory = indexedDB): QuotaFault {
  const failing = new Map<string, { name: string; left: number }[]>()

  /** The error the next write to `store` fails with, if any. */
  const nextFailure = (store: string): string | undefined => {
    const queue = failing.get(store) ?? []
    const head = queue[0]
    if (head === undefined) {
      return undefined
    }
    head.left -= 1
    if (head.left <= 0) {
      queue.shift()
    }
    return head.name
  }

  const wrapStore = (store: IDBObjectStore): IDBObjectStore =>
    wrap(store, {
      put: (...args: Parameters<IDBObjectStore['put']>) => {
        const name = nextFailure(store.name)
        if (name !== undefined) {
          throw new DOMException(`The write failed: ${name}.`, name)
        }
        return store.put(...args)
      },
    })

  const wrapTransaction = (tx: IDBTransaction): IDBTransaction =>
    wrap(tx, { objectStore: (name: string) => wrapStore(tx.objectStore(name)) })

  const wrapDatabase = (db: IDBDatabase): IDBDatabase =>
    wrap(db, {
      transaction: (...args: Parameters<IDBDatabase['transaction']>) =>
        wrapTransaction(db.transaction(...args)),
    })

  const factory = wrap(real, {
    open: (name: string, version?: number) => {
      const request = real.open(name, version)
      return new Proxy(request, {
        get(target, key) {
          if (key === 'result') {
            return wrapDatabase(target.result)
          }
          const value = Reflect.get(target, key, target)
          return typeof value === 'function' ? value.bind(target) : value
        },
        set(target, key, value) {
          return Reflect.set(target, key, value, target)
        },
      })
    },
  })

  return {
    factory,
    failWrites(store, times, name = 'QuotaExceededError') {
      failing.set(store, [...(failing.get(store) ?? []), { name, left: times }])
    },
  }
}

/** A proxy over a DOM object: `overrides` win, everything else reaches the real object. */
function wrap<T extends object>(target: T, overrides: Record<string, unknown>): T {
  return new Proxy(target, {
    get(real, key) {
      if (typeof key === 'string' && key in overrides) {
        return overrides[key]
      }
      const value = Reflect.get(real, key, real)
      return typeof value === 'function' ? value.bind(real) : value
    },
    set(real, key, value) {
      return Reflect.set(real, key, value, real)
    },
  })
}
