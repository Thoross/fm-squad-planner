// createSave: a whole save in one transaction under one batch key (ADR 0006,
// ADR 0009 §7, ADR 0010), in the ticket's order: claim the key, then Groups A
// and B, then the insert.
//
// Validation comes after the claim, so a reused key is always key_reused and a
// landed request always replays its stored 201, even once a later package
// release would refuse its body. For a create, the save "as the batch leaves
// it" is the document itself, so one validateSave call covers both groups. It
// runs before the insert rather than after it, so a body the package refuses
// is answered with its rejections, never with a constraint error.

import { createHash } from 'node:crypto'
import { rejection, validateSave, type BatchResult } from '@thoross/fm-squad-planner-shared'
import type { Db, Tx } from '../../db/client.js'
import { isPrimaryKeyViolation } from '../../db/errors.js'
import { canonicalJson } from '../../utils/canonicalJson.js'
import { insertDocument, ownExistingRows } from './document.js'

export type CreateOutcome =
  { kind: 'result'; status: 201 | 409 | 422; result: BatchResult } | { kind: 'key_reused' }

// The pointers that would otherwise force a second UPDATE (migration 0006).
const DEFERRED_POINTERS = 'saves_active_club_fk, clubs_active_season_fk, clubs_active_formation_fk'

// A refused create, thrown out of the transaction so that everything in it,
// the key's claim included, rolls back. Only applied batches are recorded.
class Refused extends Error {
  readonly outcome: CreateOutcome
  constructor(outcome: CreateOutcome) {
    super('refused')
    this.outcome = outcome
  }
}

// ADR 0010 §1: the key is bound to a SHA-256 of the canonical request body.
// It is taken over the body as sent, not as the package parses it, so the
// stored hash does not move when a package release changes a default.
const requestHash = (batchId: string, document: unknown): Buffer =>
  createHash('sha256')
    .update(canonicalJson({ batch_id: batchId, document }))
    .digest()

// ADR 0006: an expired key is purged inside the user's next batch, rather than
// on a schedule. A refused batch rolls the purge back with everything else; the
// next applied one makes it stick.
const purgeExpiredKeys = (tx: Tx, userId: string) =>
  tx.query(
    `delete from applied_batches
      where user_id = $1 and created_at < now() - interval '24 hours'`,
    [userId],
  )

// Claims the key, or finds it taken. A concurrent request under the same key
// blocks on the primary key until the first commits, then finds its row.
const claimKey = async (
  tx: Tx,
  userId: string,
  batchId: string,
  hash: Buffer,
): Promise<CreateOutcome | undefined> => {
  const claimed = await tx.query(
    `insert into applied_batches (user_id, batch_id, request_hash, response)
     values ($1, $2, $3, 'null'::jsonb)
     on conflict do nothing`,
    [userId, batchId, hash],
  )
  if (claimed.rowCount === 1) return undefined
  const { rows } = await tx.query<{ request_hash: Buffer; response: BatchResult }>(
    'select request_hash, response from applied_batches where user_id = $1 and batch_id = $2',
    [userId, batchId],
  )
  const stored = rows[0]!
  // Only an applied create is ever stored, so its status is always 201.
  return stored.request_hash.equals(hash)
    ? { kind: 'result', status: 201, result: stored.response }
    : { kind: 'key_reused' }
}

// The save's revision. A conflict on child rows of a save that does not exist
// yet reports 0, the revision every save starts at (ADR 0006).
const currentRevision = async (tx: Tx, saveId: string): Promise<number> => {
  const { rows } = await tx.query<{ revision: string }>(
    'select revision from save_revisions where save_id = $1',
    [saveId],
  )
  return rows.length === 0 ? 0 : Number(rows[0]!.revision)
}

// An id held by another user. The answer says nothing about that row, not even
// which id it was (ADR 0006, Consequences).
const foreignIds = (batchId: string): CreateOutcome => ({
  kind: 'result',
  status: 422,
  result: {
    outcome: 'invalid',
    batch_id: batchId,
    rejections: [rejection({ entity: 'batch' }, 'duplicate', 'This save cannot be created.')],
  },
})

export const createSave = async (
  db: Db,
  userId: string,
  batchId: string,
  body: unknown,
): Promise<CreateOutcome> => {
  const hash = requestHash(batchId, body)
  try {
    return await db.withUser(userId, async (tx) => {
      await purgeExpiredKeys(tx, userId)
      const replay = await claimKey(tx, userId, batchId, hash)
      if (replay) return replay

      const checked = validateSave(body)
      if (!checked.ok) {
        throw new Refused({
          kind: 'result',
          status: 422,
          result: { outcome: 'invalid', batch_id: batchId, rejections: checked.rejections },
        })
      }
      const document = checked.value

      // The caller's own rows. When the save root is among them, an earlier
      // attempt of this upload landed and its key has gone, and the save row
      // alone answers (ADR 0010 §3), as the local store answers. Otherwise each
      // own row met is reported, which only a buggy client can cause.
      const met = await ownExistingRows(tx, document)
      const root = met.filter((row) => row.entity === 'save')
      const stale = root.length > 0 ? root : met
      if (stale.length > 0) {
        throw new Refused({
          kind: 'result',
          status: 409,
          result: {
            outcome: 'conflict',
            batch_id: batchId,
            revision: await currentRevision(tx, document.save.id),
            rows: stale,
          },
        })
      }

      await tx.query(`set constraints ${DEFERRED_POINTERS} deferred`)
      let versions
      try {
        versions = await insertDocument(tx, userId, document)
      } catch (error) {
        if (isPrimaryKeyViolation(error)) throw new Refused(foreignIds(batchId))
        throw error
      }
      await tx.query('insert into save_revisions (save_id, user_id, revision) values ($1, $2, 0)', [
        document.save.id,
        userId,
      ])

      const result: BatchResult = { outcome: 'applied', batch_id: batchId, revision: 0, versions }
      await tx.query(
        'update applied_batches set response = $3 where user_id = $1 and batch_id = $2',
        [userId, batchId, JSON.stringify(result)],
      )
      return { kind: 'result', status: 201, result } satisfies CreateOutcome
    })
  } catch (error) {
    if (error instanceof Refused) return error.outcome
    throw error
  }
}
