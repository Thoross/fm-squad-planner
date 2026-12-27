// What fills a scripted store. Apart from `accountFixtures`, which imports the
// active save, so that a mock of that module can import this.
import { StorageError, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { vi } from 'vite-plus/test'
import { newSave } from '#specs/fixtures/newSave.ts'
import { row } from './rows'
import type { ScriptedStore } from './scripted-store'

export const stamped = (save: SaveBundle): SaveBundle => {
  return {
    ...save,
    save: { ...save.save, version: 1 },
    clubs: save.clubs.map((c) => ({ ...c, version: 1 })),
    seasons: save.seasons.map((s) => ({ ...s, version: 1 })),
    players: save.players.map((p) => ({ ...p, version: 1 })),
  }
}

export const named = (name: string): SaveBundle => {
  const bundle = stamped(newSave())
  return { ...bundle, save: { ...bundle.save, name } }
}

export const rowOf = (bundle: SaveBundle, is_active = false) =>
  row({ id: bundle.save.id, name: bundle.save.name, is_active })

/** What the remote store rejects with for a save the account no longer has. */
export const gone = () => new StorageError('unavailable', 'gone', { cause: 'not_found' })

/** Make `store` an account holding `bundles`, whose writes the test still answers. */
export function holds(store: ScriptedStore, bundles: SaveBundle[]): void {
  const saves = [...bundles]
  vi.mocked(store.listSaves).mockImplementation(async () => saves.map((b) => rowOf(b)))
  vi.mocked(store.loadSave).mockImplementation(async (id) => {
    const document = saves.find((b) => b.save.id === id)
    if (document === undefined) {
      throw gone()
    }
    return { revision: 7, document: structuredClone(document) }
  })
  vi.mocked(store.createSave).mockImplementation(async (bundle, batch_id) => {
    saves.push(stamped(bundle))
    return { outcome: 'applied', batch_id, revision: 0, versions: [] }
  })
  vi.mocked(store.deleteSave).mockImplementation(async (id) => {
    saves.splice(
      saves.findIndex((b) => b.save.id === id),
      1,
    )
    return { outcome: 'deleted' }
  })
  vi.mocked(store.setActiveSave).mockResolvedValue()
  vi.mocked(store.checkCapacity).mockResolvedValue()
  vi.mocked(store.getSnapshot).mockResolvedValue(null)
}
