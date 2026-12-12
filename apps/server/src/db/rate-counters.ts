// The Postgres counters behind the per-account and global limits (ADR 0023 §9,
// migration 0009). The SQL keeps the counts; the figures stay in the limits
// module, so each comparison happens here.

import type { Limit, Refusal } from '../limits.js'
import type { Tx } from './client.js'

// A counter's scope key: the account's users.id, the IP, or the one global row.
// A request with no CF-Connecting-IP is pooled under one key; the Worker
// always sends it, so only a misconfigured path lands there.
export const GLOBAL_KEY = 'global'
export const ipKey = (ip: string | undefined): string => `ip:${ip || 'unknown'}`

export interface Hit {
  readonly limit: Limit
  readonly key: string
  // What the request adds: 1 for a count, bytes for a budget, 0 to read only.
  readonly amount: number
}

export interface Counted {
  // The refused limit whose window rolls last, so a client that waits
  // Retry-After clears every limit it met. Undefined if none refused.
  readonly refusal: Refusal | undefined
  // Each counter's total after this call, in the order of `hits`.
  readonly totals: readonly number[]
}

// A limit refuses once its window's total exceeds its figure. A count limit
// counts the attempt itself, so the 121st request in a minute is the first
// refused. A budget read with amount 0 refuses once an earlier read crossed
// the figure (ADR 0023 §5).
export const refusalAmong = (
  hits: readonly Hit[],
  totals: readonly number[],
  retryAfters: readonly number[],
): Refusal | undefined => {
  let refusal: Refusal | undefined
  hits.forEach(({ limit }, i) => {
    if (totals[i]! <= limit.max) return
    if (refusal === undefined || retryAfters[i]! > refusal.retryAfter) {
      refusal = { reason: limit.reason, scope: limit.scope, retryAfter: retryAfters[i]! }
    }
  })
  return refusal
}

// Adds every hit in one statement. Attempts count, not successes (ADR 0023
// §8): the caller hits before it does the work.
export const hitLimits = async (tx: Tx, hits: readonly Hit[], at: Date): Promise<Counted> => {
  if (hits.length === 0) return { refusal: undefined, totals: [] }
  const { rows } = await tx.query<{ total: string; retry_after: number }>(
    'select total, retry_after from hit_limits($1, $2, $3, $4, $5)',
    [
      hits.map((h) => h.key),
      hits.map((h) => h.limit.name),
      hits.map((h) => h.limit.window),
      hits.map((h) => h.amount),
      at,
    ],
  )
  const totals = rows.map((r) => Number(r.total))
  return {
    refusal: refusalAmong(
      hits,
      totals,
      rows.map((r) => r.retry_after),
    ),
    totals,
  }
}

// Charges the caller's account and the global day with a read's response
// bytes, in the read's own user transaction. Answers the global total.
export const addReadBytes = async (
  tx: Tx,
  limit: Limit,
  bytes: number,
  at: Date,
): Promise<number> => {
  const { rows } = await tx.query<{ total: string }>('select add_read_bytes($1, $2, $3) as total', [
    limit.name,
    bytes,
    at,
  ])
  return Number(rows[0]!.total)
}
