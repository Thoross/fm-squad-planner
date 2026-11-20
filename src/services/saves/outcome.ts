// What a save write answers, and how a refusal leaves its transaction.
//
// A refusal is thrown as Refused, so that everything the transaction did, the
// batch key's claim included, rolls back (ADR 0006: only applied writes are
// recorded). The route turns the outcome into a response.

import {
  rejection,
  type BatchResult,
  type ConflictRow,
  type Rejection,
  type Revision,
} from '@thoross/fm-squad-planner-shared'
import { isPrimaryKeyViolation } from '../../db/errors.js'
import type { Refusal } from '../../limits.js'

// Which storage-cap limit a 507 met (ADR 0022 §4).
export type FullReason = 'save_count' | 'bytes'

// `not_found`, `key_reused`, `full` and `rate_limited` are error envelopes;
// everything else is a BatchResult under its status.
export type WriteOutcome =
  | { kind: 'result'; status: 200 | 201 | 409 | 422; result: BatchResult }
  | { kind: 'key_reused' }
  | { kind: 'not_found' }
  | { kind: 'full'; reason: FullReason }
  | { kind: 'rate_limited'; refusal: Refusal }

export class Refused extends Error {
  readonly outcome: WriteOutcome
  constructor(outcome: WriteOutcome) {
    super('refused')
    this.outcome = outcome
  }
}

// Runs a write, answering a refusal with its outcome.
export const unlessRefused = async (write: () => Promise<WriteOutcome>): Promise<WriteOutcome> => {
  try {
    return await write()
  } catch (error) {
    if (error instanceof Refused) return error.outcome
    throw error
  }
}

export const notFound = (): Refused => new Refused({ kind: 'not_found' })

// 507: the account can hold no more (ADR 0022 §4).
export const full = (reason: FullReason): Refused => new Refused({ kind: 'full', reason })

// 429: the account's batch store is over its budget (ADR 0023 §4).
export const rateLimitedWrite = (refusal: Refusal): Refused =>
  new Refused({ kind: 'rate_limited', refusal })

// 422: a body the package refuses.
export const invalid = (batchId: string, rejections: readonly Rejection[]): Refused =>
  new Refused({
    kind: 'result',
    status: 422,
    result: { outcome: 'invalid', batch_id: batchId, rejections },
  })

// 409: rows that are stale or gone, with the save's current revision.
export const conflict = (
  batchId: string,
  revision: Revision,
  rows: readonly ConflictRow[],
): Refused =>
  new Refused({
    kind: 'result',
    status: 409,
    result: { outcome: 'conflict', batch_id: batchId, revision, rows },
  })

// Runs a write's inserts. A primary-key collision there is an id held by
// another user: row-level security hid the row from every lookup before it. The
// refusal says nothing about that row, not even which id it was (ADR 0006,
// Consequences).
export const insertingAs = async <T>(batchId: string, insert: () => Promise<T>): Promise<T> => {
  try {
    return await insert()
  } catch (error) {
    if (!isPrimaryKeyViolation(error)) throw error
    throw invalid(batchId, [
      rejection({ entity: 'batch' }, 'duplicate', 'This change cannot be saved.'),
    ])
  }
}
