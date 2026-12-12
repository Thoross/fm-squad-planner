// createSave: a whole save in one transaction under one batch key (ADR 0006,
// ADR 0009 §7, ADR 0010), in the ticket's order: claim the key, then Groups A
// and B, then the storage cap around the insert (ADR 0022 §2). The account
// lock is already held (batchKey.ts).
//
// Validation comes after the claim, so a reused key is always key_reused and a
// landed request always replays its stored 201, even once a later package
// release would refuse its body. For a create, the save "as the batch leaves
// it" is the document itself, so one validateSave call covers both groups. It
// runs before the insert rather than after it, so a body the package refuses
// is answered with its rejections, never with a constraint error.

import { validateSave } from '@thoross/fm-squad-planner-shared'
import type { Db } from '../../db/client.js'
import { STORAGE_CAP } from '../../limits.js'
import { batchKey, keyedWrite, type WriteBudget } from './batchKey.js'
import { countSaves, withinCap } from './capacity.js'
import { documentRefs, insertDocument, ownRowsAmong } from './document.js'
import { conflict, full, insertingAs, invalid, type WriteOutcome } from './outcome.js'
import { readRevision } from './revision.js'

// The pointers that would otherwise force a second UPDATE (migration 0006).
const DEFERRED_POINTERS = 'saves_active_club_fk, clubs_active_season_fk, clubs_active_formation_fk'

export const createSave = (
  db: Db,
  userId: string,
  batchId: string,
  body: unknown,
  budget: WriteBudget,
): Promise<WriteOutcome> =>
  keyedWrite(
    db,
    batchKey(userId, batchId, { batch_id: batchId, document: body }),
    201,
    budget,
    async (tx) => {
      const validated = validateSave(body)
      if (!validated.ok) throw invalid(batchId, validated.rejections)
      const document = validated.value

      // The caller's own rows. When the save root is among them, an earlier
      // attempt of this upload landed and its key has gone, and the save row
      // alone answers (ADR 0010 §3), as the local store answers. Otherwise each
      // own row met is reported, which only a buggy client can cause.
      const ownRows = await ownRowsAmong(tx, documentRefs(document))
      const saveRow = ownRows.filter((row) => row.entity === 'save')
      const conflicting = saveRow.length > 0 ? saveRow : ownRows
      if (conflicting.length > 0) {
        // Child rows of a save that does not exist yet report 0, the revision
        // every save starts at (ADR 0006).
        throw conflict(batchId, (await readRevision(tx, document.save.id)) ?? 0, conflicting)
      }

      if ((await countSaves(tx)) >= STORAGE_CAP.saves) throw full('save_count')

      await tx.query(`set constraints ${DEFERRED_POINTERS} deferred`)
      const versions = await withinCap(tx, () =>
        insertingAs(batchId, () => insertDocument(tx, userId, document)),
      )
      await tx.query('insert into save_revisions (save_id, user_id, revision) values ($1, $2, 0)', [
        document.save.id,
        userId,
      ])
      return { outcome: 'applied', batch_id: batchId, revision: 0, versions }
    },
  )
