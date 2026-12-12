import {
  rejection,
  type Batch,
  type Rejection,
  type Snapshot,
} from '@thoross/fm-squad-planner-shared'
import type { Tx } from '../../db/client.js'

// The save's one undo record (ADR 0021). A batch takes it, as Advance Season
// does, or consumes it, as an undo does. Only getSnapshot and a batch that
// deletes a club or a season read it; listSaves and loadSave never do.

// The record as the batch that took it stored it, or null.
export const readSnapshot = async (tx: Tx, saveId: string): Promise<Snapshot | null> => {
  const { rows } = await tx.query<{ record: Snapshot }>(
    'select record from snapshots where save_id = $1',
    [saveId],
  )
  return rows[0]?.record ?? null
}

// The client's local store words and codes the rule the same way
// (fm-squad-planner-client, src/lib/storage/local.ts), so both answer the
// conformance suite alike.
const MOOT = rejection(
  { entity: 'snapshot' },
  'dangling_pointer',
  'This change removes what the Advance Season undo needs, so it must also drop the undo.',
)

// ADR 0021 §3, a Group B rule: a batch that deletes the snapshot's club or its
// created season must consume the snapshot, so no Undo that can only fail is
// left behind. Deleting the previous season or an aged player is allowed. The
// row is read only when the batch deletes a club or a season.
//
// TODO(shared): ADR 0021 puts this rule in the shared package's Group B, but
// 0.5.0 does not ship it. Call the package's rule once a release carries it.
export const mootSnapshotRejections = async (
  tx: Tx,
  saveId: string,
  batch: Batch,
): Promise<Rejection[]> => {
  if (batch.consume_snapshot === true) return []
  const deletes = batch.writes.filter(
    (w) => w.op === 'delete' && (w.entity === 'club' || w.entity === 'season'),
  )
  if (deletes.length === 0) return []
  const snapshot = await readSnapshot(tx, saveId)
  if (snapshot === null) return []
  const needed = { club: snapshot.club_id, season: snapshot.created_season_id }
  const removesIt = deletes.some(
    (w) => w.op === 'delete' && w.id === needed[w.entity as 'club' | 'season'],
  )
  return removesIt ? [MOOT] : []
}

// In the batch's transaction: a taken record replaces the save's one row, and
// consuming deletes it. Group A has refused a batch that does both.
export const storeSnapshot = async (
  tx: Tx,
  userId: string,
  saveId: string,
  batch: Batch,
): Promise<void> => {
  if (batch.snapshot !== undefined) {
    await tx.query(
      `insert into snapshots (save_id, user_id, record) values ($1, $2, $3)
         on conflict (save_id) do update set record = excluded.record`,
      [saveId, userId, JSON.stringify(batch.snapshot)],
    )
  } else if (batch.consume_snapshot === true) {
    await tx.query('delete from snapshots where save_id = $1', [saveId])
  }
}
