/**
 * The storage interface's shared half: the wire types both implementations and
 * the API compile against, and the one rule — the version check — they must
 * apply identically.
 *
 * The contract is client ADR 0002 (server ADR 0007), amended by client ADRs
 * 0003 (`outdated`) and 0004 (snapshots), and by server ADR 0009 (the endpoint
 * surface: `WIRE_VERSION`, `is_active` on `SaveSummary`, a conditional
 * `deleteSave`). The conditional-write rule itself is server ADR 0006.
 *
 * Three things to hold on to:
 *
 * - **The interface persists; it does not compute.** Nothing here knows what
 *   Advance Season or depth risk is. A `Batch` is rows, not a command.
 * - **Outcomes are values, failures are errors.** `applied` / `conflict` /
 *   `invalid` come back as a `BatchResult`; `unavailable` / `full` /
 *   `unauthenticated` / `outdated` / `rate_limited` are a thrown `StorageError`.
 * - **Everything crossing is JSON-plain and `snake_case`.** No `Date`, `Map`,
 *   class instance or proxy — so a value survives `structuredClone`, IndexedDB
 *   and the network unchanged.
 */
import { type SaveBundle } from './entities.js'
import type { LoadedSave, SaveSummary } from './storage/saveSchema.js'
import { type Revision } from './storage/wire.js'
import { type Snapshot } from './storage/snapshot.js'
import { type Batch } from './storage/batch.js'
import type { DeleteSaveResult } from './storage.js'
import type { BatchResult } from './storage.js'

export * from './storage/index.js'

// ---------------------------------------------------------------------------
// The interface
// ---------------------------------------------------------------------------

export interface SaveStore {
  /** Local: zero or one. */
  listSaves(): Promise<SaveSummary[]>
  /** The whole graph and its revision, in one read. Never includes the snapshot. */
  loadSave(saveId: string): Promise<LoadedSave>
  /** A new save from a whole document — also the upload. Idempotent on `batchId`. */
  createSave(document: SaveBundle, batchId: string): Promise<BatchResult>
  /** Conditional on the caller's loaded revision. */
  deleteSave(saveId: string, revision: Revision): Promise<DeleteSaveResult>
  /** Cross-save, outside batches, unconditional. */
  setActiveSave(saveId: string): Promise<void>
  /** The cheap staleness check, made on focus and visibility. */
  isCurrent(saveId: string, revision: Revision): Promise<boolean>
  /** One user action's rows. Assumes no other batch is in flight for this save. */
  applyBatch(saveId: string, batch: Batch): Promise<BatchResult>
  /** The save's one undo record, or `null`. */
  getSnapshot(saveId: string): Promise<Snapshot | null>
}
