import type { LoadedSave, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { ActiveSave, createActiveSave } from '#lib/save/active-save.svelte.ts'
import { selectStore, type Selection } from '#lib/storage/selector.ts'
import { openLocalStore, type LocalStore } from '#lib/storage/local.ts'
import { scriptedStore, type ScriptedStore } from './scripted-store'
import { newSave } from '#specs/fixtures/newSave.ts'
import { expect, vi } from 'vite-plus/test'
import { id, player } from '#specs/fixtures/utils.ts'
import { stamped } from './holds'

export { stamped }

const opened: LocalStore[] = []

export const getOpened = () => opened

export const getBundleDetails = (bundle: SaveBundle) => {
  const club = bundle.clubs[0]!
  const other = { ...club, id: id(), name: 'Other Club', active_season_id: null }
  const elsewhere = { ...player(other.id, 'At Another Club'), version: 1 }

  return { bundle, elsewhere, club, other }
}

export const getSaveFixtures = async (saveData: SaveBundle) => {
  return await onScripted(saveData)
}

/** An active save over a database of its own, or over `name` to share one like a second tab. */
export const onLocal = (name = `fmsp-active-${id()}`): { save: ActiveSave; name: string } => {
  const save = createActiveSave({
    select: () =>
      selectStore({
        account: scriptedStore(),
        openLocal: async () => {
          const store = await openLocalStore({ name })
          opened.push(store)
          return store
        },
      }),
  })
  return { save, name }
}

/** An active save that has created `bundle` and loaded it. */
export const created = async (bundle: SaveBundle = newSave(), name?: string) => {
  const local = onLocal(name)
  expect(await local.save.createSave(bundle)).toEqual({ ok: true })
  return { ...local, bundle }
}

/** An active save over a scripted store, already holding `bundle` at revision 0. */
export const onScripted = async (bundle: SaveBundle = stamped(newSave())) => {
  const store: ScriptedStore = scriptedStore()
  const loaded: LoadedSave = { revision: 0, document: bundle }
  vi.mocked(store.loadSave).mockImplementation(() => Promise.resolve(structuredClone(loaded)))
  // It is asked again only once the save has gone, and then there is none.
  const select = vi
    .fn<() => Promise<Selection>>()
    .mockResolvedValueOnce({ mode: 'local', store, saveId: bundle.save.id })
    .mockResolvedValue({ mode: 'local', store, saveId: null })
  const save = createActiveSave({ select })
  await save.boot()
  return { save, store, bundle }
}
