// An active save holding a fixture save, for components that only read it.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { createActiveSave, type ActiveSave } from '#lib/save/active-save.svelte.ts'
import { newSave } from '../../storage/testing/fixtures'

export function loaded(
  bundle: SaveBundle = newSave(),
  save: ActiveSave = createActiveSave(),
): ActiveSave {
  save.current = { revision: 0, document: bundle }
  save.status = 'ready'
  return save
}
