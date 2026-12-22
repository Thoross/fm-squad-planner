// The local document's schema migrations (ADR 0003 §3): forward-only pure
// functions from one stored shape to the next, chained from the stored
// `schema_version` to the current one. No IndexedDB here — the store runs the
// chain inside `loadSave` and decides what to write.
import { StorageError, validateSave } from '@thoross/fm-squad-planner-shared'
import type { StoredSave } from './stored'

/**
 * The stored shape this code reads and writes. Bumped only when that shape
 * changes, independent of the shared package's semver. It starts at 1.
 */
export const CURRENT_SCHEMA_VERSION = 3

/** `steps[n]` takes a document at `schema_version` n to n + 1. */
export interface MigrationChain {
  readonly current: number
  readonly steps: Readonly<Record<number, (doc: unknown) => unknown>>
}

/** The schema_version 1 shape, as far as its step to 2 reads it. */
type StoredV1 = { schema_version: number; document: { transfer_plan_targets?: object[] } }

/** The schema_version 2 shape, as far as its step to 3 reads it. */
type StoredV2 = { document: { save?: { manager_name?: unknown } } }

/** The newest `updated_at` among a document's rows, all written by this store's clock. */
const newestUpdate = (document: object): string | undefined =>
  Object.values(document)
    .flat()
    .map((row: { updated_at?: unknown } | null) => row?.updated_at)
    .filter((at) => typeof at === 'string')
    .sort()
    .at(-1)

/** The chain this build ships. */
export const MIGRATIONS: MigrationChain = {
  current: CURRENT_SCHEMA_VERSION,
  steps: {
    // A target gains an expected wage, none recorded (client ADR 0030 §1). A
    // current document is read without parsing, so the defaults alone would
    // leave the keys missing rather than null.
    1: (doc) => {
      const { document, ...rest } = doc as StoredV1
      return {
        ...rest,
        schema_version: 2,
        document: {
          ...document,
          transfer_plan_targets: (document.transfer_plan_targets ?? []).map((target) => ({
            ...target,
            expected_wage_amount: null,
            expected_wage_period: null,
          })),
        },
      }
    },
    // A save gains a name, its manager's until renamed, and its edit time
    // (client ADR 0031 §§3, 4). A file's rows carry no times, so an import has
    // none here: `createSave` sets it.
    2: (doc) => {
      const { document, ...rest } = doc as StoredV2
      return {
        ...rest,
        schema_version: 3,
        edited_at: newestUpdate(document),
        document: { ...document, save: { ...document.save, name: document.save?.manager_name } },
      }
    },
  },
}

export type MigrationOutcome =
  | { readonly migrated: false; readonly stored: StoredSave }
  | { readonly migrated: true; readonly stored: StoredSave }

/**
 * Bring a stored document up to `chain.current`.
 *
 * - A document **newer** than the chain is never read: it rejects with
 *   `outdated` (ADR 0003 §4).
 * - A migrated document must pass Groups A and B, or it rejects and the caller
 *   writes nothing (ADR 0003 §3).
 * - The input is never mutated, so the caller still holds the original for the
 *   backup.
 */
export function migrate(input: unknown, chain: MigrationChain = MIGRATIONS): MigrationOutcome {
  const from = schemaVersionOf(input)
  if (from > chain.current) {
    throw new StorageError(
      'outdated',
      `stored schema_version ${from} is newer than this build's ${chain.current}`,
    )
  }
  if (from === chain.current) {
    return { migrated: false, stored: input as StoredSave }
  }

  const doc = runSteps(input, from, chain)
  const checked = validateSave((doc as StoredSave).document)
  if (!checked.ok) {
    throw new Error(
      `migrated document fails validation: ${checked.rejections.map((r) => r.message).join('; ')}`,
    )
  }
  return { migrated: true, stored: doc as StoredSave }
}

/**
 * Run the chain's steps on a copy of `doc`, from `from` up to `chain.current`,
 * and nothing else: no `outdated` check and no validation. JSON import
 * (ADR 0017 §1) runs the same steps on its file, then validates once its ids
 * are fresh.
 */
export function runSteps(doc: unknown, from: number, chain: MigrationChain = MIGRATIONS): unknown {
  let next: unknown = structuredClone(doc)
  for (let version = from; version < chain.current; version++) {
    const step = chain.steps[version]
    if (step === undefined) {
      throw new Error(`no migration from schema_version ${version}`)
    }
    next = step(next)
    if (schemaVersionOf(next) !== version + 1) {
      throw new Error(`migration from schema_version ${version} did not produce ${version + 1}`)
    }
  }
  return next
}

function schemaVersionOf(doc: unknown): number {
  const version = (doc as { schema_version?: unknown } | null)?.schema_version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('stored document has no valid schema_version')
  }
  return version
}
