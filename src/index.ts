/**
 * `@thoross/fm-squad-planner-shared` — the one home for the rules both halves
 * of FM Squad Planner apply.
 *
 * The design note says validation lives in one place *and* that local mode
 * works with no account and no network. Client ADR 0001 resolves that as **one
 * home per rule**: Groups A and B live here and run on both sides, while
 * Group C — ownership, the storage cap, cross-save uniqueness, rate limits —
 * lives in the API, because it needs a session.
 *
 * Three layers, each with one job:
 *
 * 1. **This package reports.** It decides whether data is acceptable and
 *    produces the user-facing rejection list.
 * 2. **The API authorises** Group C and **re-validates every write** with this
 *    package. No fast path, no trusted caller.
 * 3. **The DDL guarantees integrity.** A constraint violation reaching a user
 *    means layers 1 and 2 both had a bug.
 *
 * Subpaths: `./catalogue` for the game's reference data and the nations,
 * `./import-format` for the canonical import format (server ADR 0008).
 */
export * from './vocabularies.js';
export * from './scalars.js';
export * from './entities.js';
export * from './rejection.js';
export * from './validation/index.js';
export * from './storage.js';

/** The package's own version, so a consumer can report what rules it is running. */
export const SHARED_PACKAGE_VERSION = '0.5.0';
