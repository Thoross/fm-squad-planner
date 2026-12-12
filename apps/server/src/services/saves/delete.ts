import type { Db } from '../../db/client.js'
import { readRevision } from './revision.js'

// deleteSave (ADR 0009 §5). The delete is conditional on the caller's
// revision: a device showing an old copy must not delete work done since on
// another device.

export type DeleteOutcome =
  | { kind: 'deleted' }
  | { kind: 'not_found' }
  | { kind: 'conflict'; revision: number }

// The revision row is taken for update, so a batch on the save waits for the
// delete and then finds no save. Deleting the save row cascades through the
// whole graph: its clubs and everything below them, the revision row, the
// snapshot and the active-save pointer.
export const deleteSave = (
  db: Db,
  userId: string,
  saveId: string,
  revisions: Set<number>,
): Promise<DeleteOutcome> =>
  db.withUser(userId, async (tx): Promise<DeleteOutcome> => {
    const revision = await readRevision(tx, saveId, 'update')
    if (revision === undefined) return { kind: 'not_found' }
    if (!revisions.has(revision)) return { kind: 'conflict', revision }
    await tx.query('delete from saves where id = $1', [saveId])
    return { kind: 'deleted' }
  })
