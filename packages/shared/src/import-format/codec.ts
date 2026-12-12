/**
 * CSV and JSON: **one format, two decoders** (server ADR 0008 §4).
 *
 * Each decoder turns a file's text into plain objects for the one
 * `canonicalRowSchema`; neither validates a row. A decoder fails only when the
 * file itself cannot be read as rows — malformed JSON, a CSV header with an
 * unknown column — because then no row can be trusted. Everything per-row is
 * `validateCanonicalRows`'s job, so a bad row never sinks the good ones.
 *
 * There is no format version (§5): a stale file fails loudly here or in
 * validation and is regenerated, not migrated.
 */

export * from './codecs/index.js'
