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
import { rateLimitedWrite, unlessRefused, type WriteOutcome } from './outcome.js'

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

// What a keyed write is measured against (ADR 0023 §4): the account's
// applied_batches budget, and the time the request is placed at. That time is
// the app's clock, so the 24-hour key lifetime and the budget's Retry-After
// follow the same clock as every other limit, and a test can move it.
export interface WriteBudget {
  readonly at: Date
  readonly batchStoreBytes: number
}

type Claim = { kind: 'claimed' } | { kind: 'key_reused' } | { kind: 'stored'; result: BatchResult }

// ADR 0023 §4: the account's live keys, measured after the purge, bound what
// applied_batches can hold for it. A stored response is kept whole, so a
// replay can answer exactly (ADR 0009), and a count limit alone cannot bound
// it. Only a new claim is measured: a replay stores nothing. Retry-After is
// when the oldest live key expires, the soonest the store can shrink.
const withinBatchStore = async (tx: Tx, userId: string, budget: WriteBudget): Promise<void> => {
  const { rows } = await tx.query<{ bytes: string; retry_after: number }>(
    `select coalesce(sum(pg_column_size(response)), 0) as bytes,
            greatest(1, ceil(extract(epoch from
              min(created_at) + interval '24 hours' - $2::timestamptz)))::integer as retry_after
       from applied_batches
      where user_id = $1`,
    [userId, budget.at],
  )
  const { bytes, retry_after: retryAfter } = rows[0]!
  if (Number(bytes) > budget.batchStoreBytes) {
    throw rateLimitedWrite({ reason: 'batch_store', scope: 'account', retryAfter })
  }
}

// A key expires 24 hours after it was claimed, at that instant, so the
// batch-store budget's Retry-After names a time the key is really gone. An
// expired key is purged inside the user's own write rather than on a
// schedule (ADR 0006); a refused write rolls the purge back with everything
// else, and the next applied one makes it stick. A concurrent request under the
// same key blocks on the primary key until the first commits, then finds it.
const claim = async (tx: Tx, key: BatchKey, budget: WriteBudget): Promise<Claim> => {
  await tx.query(
    `delete from applied_batches
      where user_id = $1 and created_at <= $2::timestamptz - interval '24 hours'`,
    [key.userId, budget.at],
  )
  const claimed = await tx.query(
    `insert into applied_batches (user_id, batch_id, request_hash, response, created_at)
     values ($1, $2, $3, 'null'::jsonb, $4)
     on conflict do nothing`,
    [key.userId, key.batchId, key.hash, budget.at],
  )
  if (claimed.rowCount === 1) {
    await withinBatchStore(tx, key.userId, budget)
    return { kind: 'claimed' }
  }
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
  budget: WriteBudget,
  write: (tx: Tx) => Promise<BatchResult>,
): Promise<WriteOutcome> =>
  unlessRefused(() =>
    db.withUser(key.userId, async (tx): Promise<WriteOutcome> => {
      // First, so one account's writes are serialised (ADR 0022 §5): every
      // createSave and every batch, pure-delete ones included, since ticket
      // 13's batch-store budget is checked in each (ADR 0023 §4). Taken before
      // the save's revision row, in every write, so the two never deadlock.
      await lockAccount(tx)
      const claimed = await claim(tx, key, budget)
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
