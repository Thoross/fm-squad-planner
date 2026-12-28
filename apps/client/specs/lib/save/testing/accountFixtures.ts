import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { vi } from 'vite-plus/test'
import {
  createActiveSave,
  type ActiveSave,
  type ActiveSaveOptions,
} from '#lib/save/active-save.svelte.ts'
import type { Selection } from '#lib/storage/selector.ts'
import { holds } from './holds'
import { scriptedStore } from './scripted-store'

/** An active save over an account holding `bundles`, the first of them open. */
export async function inAccount(bundles: SaveBundle[], options: ActiveSaveOptions = {}) {
  const store = scriptedStore()
  holds(store, bundles)
  const select = vi.fn(async ({ checking }: { checking: () => void }): Promise<Selection> => {
    checking()
    return { mode: 'account', store, saveId: (await store.listSaves())[0]?.id ?? null }
  })
  const save = createActiveSave({ select, account: store, storage: null, ...options })
  await save.boot()
  return { save, store, select }
}

/** One unsaved change: the open save's name. */
export const rename = (save: ActiveSave, name = 'Renamed') =>
  save.edit([{ op: 'update', entity: 'save', row: { ...save.current!.document.save, name } }])
