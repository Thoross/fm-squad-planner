import type { Tx } from '../../db/client.js'

// A save's revision (ADR 0006), or undefined when the caller holds no such
// save: row-level security hides another user's, so it reads as missing.
//
// `share` takes FOR SHARE on the row, holding off a concurrent batch's bump
// until the transaction ends, so whatever is read alongside matches it.
export const readRevision = async (
  tx: Tx,
  saveId: string,
  { share }: { share: boolean },
): Promise<number | undefined> => {
  const { rows } = await tx.query<{ revision: string }>(
    `select revision from save_revisions where save_id = $1${share ? ' for share' : ''}`,
    [saveId],
  )
  return rows.length === 0 ? undefined : Number(rows[0]!.revision)
}
