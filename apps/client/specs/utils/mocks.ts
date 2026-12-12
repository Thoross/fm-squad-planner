import { vi } from 'vite-plus/test'
import type { Batch, SaveBundle } from '@thoross/fm-squad-planner-shared'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import {
  appliedFor,
  scriptedStore,
  type ScriptedStore,
} from '#specs/lib/save/testing/scripted-store.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

export const shared = {} as { store: ScriptedStore; bundle: SaveBundle }

export async function mockActiveSave(
  importOriginal: () => Promise<unknown>,
  bundle = newSave(),
  options: Pick<ActiveSaveModule.ActiveSaveOptions, 'storage'> = {},
) {
  const actual = (await importOriginal()) as typeof ActiveSaveModule
  const store = (shared.store = scriptedStore())
  shared.bundle = bundle
  vi.mocked(store.loadSave).mockImplementation(() =>
    Promise.resolve({ revision: 0, document: structuredClone(bundle) }),
  )
  return {
    ...actual,
    activeSave: actual.createActiveSave({
      ...options,
      select: () => Promise.resolve({ mode: 'local' as const, store, saveId: bundle.save.id }),
    }),
  }
}

/** Load test data as a fresh revision, as the store would return it. */
export function loadFixture(save: ActiveSaveModule.ActiveSave, bundle: SaveBundle): void {
  save.current = { revision: 0, document: bundle }
}

/** Answer each pending write as the local store would. */
export function acknowledgeWrites(store: ScriptedStore, onBatch?: (batch: Batch) => void): void {
  for (const sent of store.sent.splice(0)) {
    onBatch?.(sent.batch)
    sent.resolve(appliedFor(sent.batch, 1))
  }
}

export function settleWrites(
  save: ActiveSaveModule.ActiveSave,
  store: ScriptedStore,
  onBatch?: (batch: Batch) => void,
): Promise<void> {
  return vi.waitFor(() => {
    acknowledgeWrites(store, onBatch)
    if (save.saving !== 'idle') {
      throw new Error(`Expected an idle write queue, received ${save.saving}.`)
    }
  })
}
