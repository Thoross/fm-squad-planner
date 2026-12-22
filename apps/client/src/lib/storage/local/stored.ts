// What the `saves` store holds for one save (ADR 0003 §2): the whole graph
// with every row's `version`, the save's `revision` and edit time, the `schema_version`,
// and the recent batch keys it has applied.
import type { BatchResult, Revision, SaveBundle } from '@thoross/fm-squad-planner-shared'

/** One applied batch's key and the result it answered, for replay. */
export interface AppliedBatch {
  readonly batch_id: string
  readonly result: BatchResult
}

export interface StoredSave {
  readonly schema_version: number
  readonly revision: Revision
  /** When a batch last moved the revision, or the save was created (ADR 0031 §4). */
  readonly edited_at: string
  readonly document: SaveBundle
  /**
   * The most recent applied batches, newest last, so a retry of one replays
   * its result instead of conflicting with its own write (server ADR 0006).
   * Only applied batches are kept: a refused batch committed nothing.
   */
  readonly applied_batches: readonly AppliedBatch[]
}

/**
 * How many applied batch keys a save remembers. The server keeps 24 hours'
 * worth; locally a retry follows its batch within seconds, and one queue
 * dispatches one batch at a time, so a short window is enough.
 */
export const APPLIED_BATCH_WINDOW = 100
