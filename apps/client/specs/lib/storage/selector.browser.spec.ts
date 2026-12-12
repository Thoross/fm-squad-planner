// The selector over real IndexedDB (ADR 0002 §9): a local save wins, and with
// none the local store is handed over empty.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { LOCAL_DB_NAME, openLocalStore, type LocalStore } from '#lib/storage/local.ts'
import { selectStore } from '#lib/storage/selector.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'

const opened: LocalStore[] = []

async function open(name: string): Promise<LocalStore> {
  const store = await openLocalStore({ name })
  opened.push(store)
  return store
}

afterEach(() => {
  for (const store of opened.splice(0)) {
    store.close()
  }
})

describe('selectStore', () => {
  it('opens the local save when there is one', async () => {
    const name = `fmsp-select-${id()}`
    const save = newSave()
    await (await open(name)).createSave(save, id())

    const selection = await selectStore(() => open(name))

    expect(selection).toMatchObject({ mode: 'local', saveId: save.save.id })
  })

  it('hands over the local store, empty, when there is none', async () => {
    const selection = await selectStore(() => open(`fmsp-select-${id()}`))

    expect(selection).toMatchObject({ mode: 'local', saveId: null })
    await expect(selection.store.listSaves()).resolves.toEqual([])
  })

  it('opens the app database by default', async () => {
    const selection = await selectStore()

    expect(selection.mode).toBe('local')
    ;(selection.store as LocalStore).close()
    indexedDB.deleteDatabase(LOCAL_DB_NAME)
  })

  it('rejects as the local store does when storage is blocked', async () => {
    const blocked = {
      open: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    } as unknown as IDBFactory

    await expect(selectStore(() => openLocalStore({ indexedDB: blocked }))).rejects.toMatchObject({
      kind: 'unavailable',
    })
  })
})
