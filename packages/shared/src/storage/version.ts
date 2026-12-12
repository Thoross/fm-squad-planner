import type { SaveBundle } from '../entities.js'
import {
  writeId,
  type Batch,
  type BatchEntity,
  type CreatableEntity,
  type EntityRow,
} from './batch.js'

/** A stored row and its current version, as an implementation finds it. */
export interface StoredRow<E extends BatchEntity = BatchEntity> {
  readonly version: number
  readonly row: EntityRow<E>
}

/** How the version check asks an implementation what it holds. */
export type StoredRowLookup = <E extends BatchEntity>(
  entity: E,
  id: string,
) => StoredRow<E> | undefined

/** A refused row whose stored version is not the base: the current row comes back. */
export type StaleRow = {
  [E in BatchEntity]: {
    readonly reason: 'stale'
    readonly entity: E
    readonly id: string
    readonly current: EntityRow<E>
  }
}[BatchEntity]

/** A refused update to a row deleted elsewhere. Never re-inserted. */
export interface GoneRow {
  readonly reason: 'gone'
  readonly entity: BatchEntity
  readonly id: string
}

export type ConflictRow = StaleRow | GoneRow

/** A row's version after the batch applies. Deleted rows are not listed. */
export interface WrittenVersion {
  readonly entity: BatchEntity
  readonly id: string
  readonly version: number
}

export type VersionCheck =
  | { readonly ok: true; readonly versions: readonly WrittenVersion[] }
  | { readonly ok: false; readonly rows: readonly ConflictRow[] }

/**
 * Decide, for every write in a batch, whether it applies — server ADR 0006's
 * table, which both the local implementation and the API run:
 *
 * | op | row at base | row at another version | row missing |
 * |---|---|---|---|
 * | create | — | **stale** | inserted, version 1 |
 * | update | applied, version + 1 | **stale** | **gone** |
 * | delete | deleted | **stale** | success (idempotent) |
 *
 * **Any refused row refuses the whole batch**, and every refused row is
 * reported, not only the first. On success it returns each written row's new
 * version, which the `applied` result carries.
 *
 * It checks against the rows **before** the batch, which is why a row may be
 * written only once per batch. It neither applies nor validates: run
 * `validateBatch` first and `validateSaveAfterBatch` on the result.
 */
export function checkBatchVersions(batch: Batch, lookup: StoredRowLookup): VersionCheck {
  const rows: ConflictRow[] = []
  const versions: WrittenVersion[] = []

  for (const write of batch.writes) {
    const id = writeId(write)
    const stored = lookup(write.entity, id)
    const stale = () =>
      rows.push({ reason: 'stale', entity: write.entity, id, current: stored!.row } as StaleRow)

    switch (write.op) {
      case 'create':
        if (stored !== undefined) stale()
        else versions.push({ entity: write.entity, id, version: 1 })
        break
      case 'update':
        if (stored === undefined) rows.push({ reason: 'gone', entity: write.entity, id })
        else if (stored.version !== write.row.version) stale()
        else versions.push({ entity: write.entity, id, version: stored.version + 1 })
        break
      case 'delete':
        if (stored !== undefined && stored.version !== write.version) stale()
        break
    }
  }

  return rows.length > 0 ? { ok: false, rows } : { ok: true, versions }
}

/** Where each batch entity's rows live in a `SaveBundle`. */
const BUNDLE_COLLECTIONS = {
  club: 'clubs',
  season: 'seasons',
  player: 'players',
  formation: 'formations',
  formation_position: 'formation_positions',
  depth_slot: 'depth_slots',
  transfer_plan: 'transfer_plans',
  transfer_plan_sale: 'transfer_plan_sales',
  transfer_plan_target: 'transfer_plan_targets',
} as const satisfies Record<CreatableEntity, keyof SaveBundle>

/**
 * A `StoredRowLookup` over a whole save — the local implementation's, and any
 * test's.
 *
 * A stored row with no `version` is treated as version 0, which no write can
 * carry: every create or update against it is `stale` rather than silently
 * overwriting a row of unknown provenance.
 */
export function bundleLookup(bundle: SaveBundle): StoredRowLookup {
  const index = new Map<string, { version?: number | undefined }>()
  index.set(`save:${bundle.save.id}`, bundle.save)
  for (const [entity, collection] of Object.entries(BUNDLE_COLLECTIONS)) {
    for (const row of bundle[collection] as ReadonlyArray<{ id: string; version?: number }>) {
      index.set(`${entity}:${row.id}`, row)
    }
  }
  return <E extends BatchEntity>(entity: E, id: string) => {
    const row = index.get(`${entity}:${id}`)
    if (row === undefined) return undefined
    return { version: row.version ?? 0, row: row as EntityRow<E> }
  }
}
