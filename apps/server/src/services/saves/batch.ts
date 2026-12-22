// applyBatch: one user action on one save, in one transaction under one batch
// key (ADR 0006, ADR 0009 §7, ADR 0032 §2, ADR 0033 §1):
//
// 1. take the account lock, then claim the key, replaying a stored 200 or
//    answering key_reused;
// 2. take the save's revision row FOR UPDATE, or answer 404;
// 3. Group A (validateBatch), then 422;
// 4. the version check against the save's own rows (checkBatchVersions), and a
//    create on an id the caller holds in another save, then 409 with every
//    stale or gone row;
// 5. Group B on the save as the batch leaves it (validateSaveAfterBatch), then
//    422, together with the rule that a batch deleting the snapshot's club or
//    created season consumes it (ADR 0021 §3);
// 6. the writes, measured before and after against the storage cap unless every
//    write is a delete (ADR 0022 §2), then 507; the snapshot taken or consumed;
//    the revision bump and edit time; the key stores the response.
//
// Steps 4 and 5 run the shared package's own rules on the stored save, as the
// client's local store does, so the two implementations give the conformance
// suite the same answers. Only a batch that has passed both reaches SQL, so a
// refusal is never a constraint error.
//
// Taking the revision row first serialises batches on one save: the second
// waits at step 2 until the first commits, then checks against its rows.

import {
  bundleLookup,
  checkBatchVersions,
  validateBatch,
  validateSaveAfterBatch,
} from '@thoross/fm-squad-planner-shared'
import type { Db } from '../../db/client.js'
import { applyToBundle } from './apply.js'
import { batchKey, keyedWrite, type WriteBudget } from './batchKey.js'
import { withinCap } from './capacity.js'
import { loadDocument, ownRowsAmong, writeBatch } from './document.js'
import { conflict, insertingAs, invalid, notFound, type WriteOutcome } from './outcome.js'
import { readRevision } from './revision.js'
import { mootSnapshotRejections, storeSnapshot } from './snapshot.js'

export const applyBatch = (
  db: Db,
  userId: string,
  saveId: string,
  batchId: string,
  body: unknown,
  budget: WriteBudget,
): Promise<WriteOutcome> =>
  // The save is part of the request: one key on two saves is two requests.
  keyedWrite(
    db,
    batchKey(userId, batchId, { save_id: saveId, batch: body }),
    200,
    budget,
    async (tx) => {
      const revision = await readRevision(tx, saveId, 'update')
      if (revision === undefined) throw notFound()

      const validated = validateBatch(body)
      if (!validated.ok) throw invalid(batchId, validated.rejections)
      const batch = validated.value

      const { document: before } = await loadDocument(tx, saveId, revision)
      const check = checkBatchVersions(batch, bundleLookup(before))
      if (!check.ok) throw conflict(batchId, revision, check.rows)
      // A create the save does not hold may still be the caller's row in another
      // save: stale with its current row, as createSave answers it. Row-level
      // security hides other users' rows; those reach the insert (insertingAs).
      const creates = batch.writes.flatMap((w) =>
        w.op === 'create' ? [{ entity: w.entity, id: w.row.id }] : [],
      )
      const elsewhere = await ownRowsAmong(tx, creates)
      if (elsewhere.length > 0) throw conflict(batchId, revision, elsewhere)

      const after = applyToBundle(before, batch)
      const rejections = [
        ...validateSaveAfterBatch(batch, after),
        ...(await mootSnapshotRejections(tx, saveId, batch)),
      ]
      if (rejections.length > 0) throw invalid(batchId, rejections)

      await tx.query('set constraints all deferred')
      const write = () => insertingAs(batchId, () => writeBatch(tx, userId, saveId, batch, after))
      // A pure-delete batch cannot grow the account, so it is not measured.
      if (batch.writes.every((w) => w.op === 'delete')) await write()
      else await withinCap(tx, write)
      // The snapshot is not measured against the cap (ADR 0021 §4).
      await storeSnapshot(tx, userId, saveId, batch)
      const bumped = await tx.query<{ revision: string }>(
        `update save_revisions set revision = revision + 1, edited_at = now()
          where save_id = $1 returning revision`,
        [saveId],
      )
      return {
        outcome: 'applied',
        batch_id: batchId,
        revision: Number(bumped.rows[0]!.revision),
        versions: check.versions,
      }
    },
  )
