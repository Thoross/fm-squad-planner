// The storage cap in a write's transaction (ADR 0022 §2, §5; ADR 0023 §4).
//
// The account is measured as Postgres's JSON of each of its rows in the eleven
// save-document tables, summed in bytes. Snapshots (ADR 0021) and the
// bookkeeping tables (active_saves, applied_batches, save_revisions) are not
// part of the document, so they are not counted. Row-level security already
// confines each scan to the caller's rows; the user_id predicate says so and
// lets each table's user_id index serve it.

import type { Tx } from '../../db/client.js'
import { STORAGE_CAP } from '../../limits.js'
import { full } from './outcome.js'

export const DOCUMENT_TABLES = [
  'saves',
  'clubs',
  'seasons',
  'players',
  'player_positions',
  'formations',
  'formation_positions',
  'depth_slots',
  'transfer_plans',
  'transfer_plan_sales',
  'transfer_plan_targets',
] as const

const MEASURE = `select (${DOCUMENT_TABLES.map(
  (table) =>
    `(select coalesce(sum(octet_length(row_to_json(t)::text)), 0) from ${table} t where t.user_id = app_user_id())`,
).join(' + ')})::bigint as bytes`

// Serialises the account's writes until the transaction ends (migration 0008).
export const lockAccount = async (tx: Tx): Promise<void> => {
  await tx.query('select lock_account()')
}

export const measureAccount = async (tx: Tx): Promise<number> => {
  const { rows } = await tx.query<{ bytes: string }>(MEASURE)
  return Number(rows[0]!.bytes)
}

export const countSaves = async (tx: Tx): Promise<number> => {
  const { rows } = await tx.query<{ count: string }>(
    'select count(*) as count from saves where user_id = app_user_id()',
  )
  return Number(rows[0]!.count)
}

// Runs `write`, measuring the account before and after it. Refused, and so
// rolled back, only if the account ends over the cap and larger than it began:
// a shrinking edit is always accepted, so an account over the cap can trim its
// way back under.
export const withinCap = async <T>(tx: Tx, write: () => Promise<T>): Promise<T> => {
  const before = await measureAccount(tx)
  const result = await write()
  const after = await measureAccount(tx)
  if (after > STORAGE_CAP.bytes && after > before) throw full('bytes')
  return result
}
