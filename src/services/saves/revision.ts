import type { Tx } from '../../db/client.js'

// A save's revision (ADR 0006), or undefined when the caller holds no such
// save: row-level security hides another user's, so it reads as missing.
//
// `lock` holds the row until the transaction ends:
// - `share` holds off a batch's bump, so whatever is read alongside matches;
// - `update` takes the row for a batch, so batches on one save serialise.
export const readRevision = async (
  tx: Tx,
  saveId: string,
  lock?: 'share' | 'update',
): Promise<number | undefined> => {
  const { rows } = await tx.query<{ revision: string }>(
    `select revision from save_revisions where save_id = $1${lock ? ` for ${lock}` : ''}`,
    [saveId],
  )
  return rows.length === 0 ? undefined : Number(rows[0]!.revision)
}
