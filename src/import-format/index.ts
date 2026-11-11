/**
 * `./import-format` — the canonical import format (server ADR 0008).
 *
 * The client runs the whole pipeline — `source file → adapter → canonical rows
 * → validation → review screen → merge` — and commits one ordinary batch;
 * there is no import endpoint, so this is a **file format, not a wire
 * contract**. What lives here is everything both the pipeline and a future
 * adapter must agree on:
 *
 * - `canonicalRowSchema`, derived from the player's own fields;
 * - `fromCsv` / `fromJson`, one schema behind two decoders, and `toCsv` /
 *   `toJson` for the round trip;
 * - `validateCanonicalRows`, with rejections in the package's per-row shape;
 * - `normaliseName`, the matching key;
 * - `renderFormatDocument`, the generated document the AI prompt is written
 *   against.
 *
 * Matching, the merge and the batch are the client's.
 */
export * from './schema.js';
export * from './codec.js';
export * from './normalise.js';
export * from './document.js';

/** Where the format was decided, for a reader who lands here looking for it. */
export const IMPORT_FORMAT_ADR =
	'fm-squad-planner-server docs/adr/0008-canonical-import-format.md' as const;

/** Whether this subpath carries the schema. It does, as of `0.3.0`. */
export const IMPORT_FORMAT_DECIDED = true as const;
