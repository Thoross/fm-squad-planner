import {
  validateSaveAfterBatch,
  type Batch,
  type BatchResult,
  type Rejection,
  type Revision,
  type Snapshot,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import { makesMoot } from '#lib/season/snapshot.ts'
import { applyBatchToBundle } from './apply'
import { APPLIED_BATCH_WINDOW, type StoredSave } from './stored'

type AppliedResult = Extract<BatchResult, { outcome: 'applied' }>
type InvalidResult = Extract<BatchResult, { outcome: 'invalid' }>

export const appliedBatch = (
  batchId: string,
  revision: Revision,
  versions: readonly WrittenVersion[],
): AppliedResult => {
  return { outcome: 'applied', batch_id: batchId, revision, versions }
}

export const invalidBatch = (batchId: string, rejections: readonly Rejection[]): InvalidResult => {
  return { outcome: 'invalid', batch_id: batchId, rejections }
}

type PreparedBatch =
  | { ok: false; result: InvalidResult }
  | { ok: true; result: AppliedResult; next: StoredSave }

/** Project a batch whose row versions have already been checked, ready to persist. */
export const prepareBatch = (
  stored: StoredSave,
  batch: Batch,
  versions: readonly WrittenVersion[],
  snapshot: Snapshot | null,
  now: string,
): PreparedBatch => {
  const document = applyBatchToBundle(stored.document, batch, versions, now)
  const rejections = [
    ...validateSaveAfterBatch(batch, document),
    ...mootSnapshotRejections(batch, snapshot),
  ]
  if (rejections.length > 0) {
    return { ok: false, result: invalidBatch(batch.batch_id, rejections) }
  }

  const result = appliedBatch(batch.batch_id, stored.revision + 1, versions)
  const next: StoredSave = {
    ...stored,
    revision: result.revision,
    edited_at: now,
    document,
    applied_batches: [...stored.applied_batches, { batch_id: batch.batch_id, result }].slice(
      -APPLIED_BATCH_WINDOW,
    ),
  }
  return { ok: true, result, next }
}

/**
 * A batch that deletes the snapshot's club or its created season must also
 * consume it, so no Undo that can only fail is left behind (client ADR 0004
 * §6, made a Group B rule by server ADR 0021 §3).
 *
 * TODO(shared): server ADR 0021 puts this rule in the shared package's Group
 * B so the two stores cannot drift, but 0.5.0 does not ship it yet. Delete
 * this and call the package's rule once a release carries it.
 */
const mootSnapshotRejections = (batch: Batch, snapshot: Snapshot | null): Rejection[] => {
  if (batch.consume_snapshot === true || !makesMoot(batch.writes, snapshot)) {
    return []
  }
  return [
    {
      entity: 'snapshot',
      id: null,
      label: null,
      index: null,
      rule: 'dangling_pointer',
      path: [],
      message:
        'This change removes what the Advance Season undo needs, so it must also drop the undo.',
    },
  ]
}
