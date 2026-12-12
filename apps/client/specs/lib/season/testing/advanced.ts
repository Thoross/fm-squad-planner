// Saves for the season specs: stored (every row versioned, as the active save
// holds them once its queue has settled), and a way to apply a season batch
// as the store would.
import {
  checkBatchVersions,
  bundleLookup,
  type Batch,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { applyBatchToBundle } from '#lib/storage/local/apply.ts'

/** Every row at version 1, as a save reads straight after `createSave`. */

/** The save as the store leaves it after `batch`, or a thrown conflict. */
export function applied(save: SaveBundle, batch: Batch): SaveBundle {
  const check = checkBatchVersions(batch, bundleLookup(save))
  if (!check.ok) {
    throw new Error(`conflict: ${JSON.stringify(check.rows)}`)
  }
  return applyBatchToBundle(save, batch, check.versions, '2027-07-01T00:00:00.000Z')
}
