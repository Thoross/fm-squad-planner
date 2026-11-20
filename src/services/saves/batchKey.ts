// The batch key around a write (ADR 0006, ADR 0010 §1, ADR 0032 §2): in the
// user's transaction, take the account lock, purge their expired keys, claim
// this one or replay what it stored, run the write, and store its applied
// response with the key.
// createSave and applyBatch share one key space, so a key used by one is
// key_reused to the other.

import { createHash } from 'node:crypto'
import type { BatchResult } from '@thoross/fm-squad-planner-shared'
import type { Db, Tx } from '../../db/client.js'
import { canonicalJson } from '../../utils/canonicalJson.js'
import { lockAccount } from './capacity.js'
import { unlessRefused, type WriteOutcome } from './outcome.js'

export interface BatchKey {
  userId: string
  batchId: string
  // ADR 0010 §1: a SHA-256 of the canonical request. It is taken over the
  // request as sent, not as the package parses it, so the stored hash does
  // not move when a package release changes a default.
  hash: Buffer
}

export const batchKey = (userId: string, batchId: string, request: unknown): BatchKey => ({
  userId,
  batchId,
  hash: createHash('sha256').update(canonicalJson(request)).digest(),
})

type Claim = { kind: 'claimed' } | { kind: 'key_reused' } | { kind: 'stored'; result: BatchResult }

// An expired key is purged inside the user's own write rather than on a
// schedule (ADR 0006); a refused write rolls the purge back with everything
// else, and the next applied one makes it stick. A concurrent request under the
// same key blocks on the primary key until the first commits, then finds it.
const claim = async (tx: Tx, key: BatchKey): Promise<Claim> => {
  await tx.query(
    `delete from applied_batches
      where user_id = $1 and created_at < now() - interval '24 hours'`,
    [key.userId],
  )
  const claimed = await tx.query(
    `insert into applied_batches (user_id, batch_id, request_hash, response)
     values ($1, $2, $3, 'null'::jsonb)
     on conflict do nothing`,
    [key.userId, key.batchId, key.hash],
  )
  if (claimed.rowCount === 1) return { kind: 'claimed' }
  const { rows } = await tx.query<{ request_hash: Buffer; response: BatchResult }>(
    'select request_hash, response from applied_batches where user_id = $1 and batch_id = $2',
    [key.userId, key.batchId],
  )
  const stored = rows[0]!
  return stored.request_hash.equals(key.hash)
    ? { kind: 'stored', result: stored.response }
    : { kind: 'key_reused' }
}

// Runs `write` under the key in the user's transaction. Only an applied write
// is stored, so a replay always answers `appliedStatus`, as the first answer
// did (ADR 0009 §2). A refusal thrown by `write` rolls the claim back.
export const keyedWrite = (
  db: Db,
  key: BatchKey,
  appliedStatus: 200 | 201,
  write: (tx: Tx) => Promise<BatchResult>,
): Promise<WriteOutcome> =>
  unlessRefused(() =>
    db.withUser(key.userId, async (tx): Promise<WriteOutcome> => {
      // First, so one account's writes are serialised (ADR 0022 §5): every
      // createSave and every batch, pure-delete ones included, since ticket
      // 13's batch-store budget is checked in each (ADR 0023 §4). Taken before
      // the save's revision row, in every write, so the two never deadlock.
      await lockAccount(tx)
      const claimed = await claim(tx, key)
      if (claimed.kind === 'key_reused') return claimed
      if (claimed.kind === 'stored') {
        return { kind: 'result', status: appliedStatus, result: claimed.result }
      }
      const result = await write(tx)
      await tx.query(
        'update applied_batches set response = $3 where user_id = $1 and batch_id = $2',
        [key.userId, key.batchId, JSON.stringify(result)],
      )
      return { kind: 'result', status: appliedStatus, result }
    }),
  )
