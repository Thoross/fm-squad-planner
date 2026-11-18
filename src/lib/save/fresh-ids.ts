// Fresh ids for a whole save (ADR 0017 §3): every row's id is regenerated and
// every reference rewritten, always, not only on collision. Importing a JSON
// save needs it, and so does uploading a local save on sign-in (ticket 33).
// Above the storage interface, as ADR 0002 §6 requires. Catalogue references
// (positions, roles, nations) are natural keys, not ids, and are untouched.

type Row = Record<string, unknown>

/** A plain JSON object: not `null`, not an array. */
export const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `id`, and every `…_id` field: the save's references, as the DDL names them. */
const isIdField = (key: string) => key === 'id' || key.endsWith('_id')

/**
 * A copy of `doc` with every row's `id` replaced by `mint()` and every field
 * that referred to it rewritten to match. A reference to a row the document
 * does not hold is left alone, for validation to report.
 *
 * The rows are `doc.save` and every object in a collection of `doc`. Anything
 * else is copied as it is, so a damaged file still reaches validation.
 */
export function mintFreshIds<T extends object>(doc: T, mint: () => string): T {
  const copy = structuredClone(doc) as Row
  const rows = [copy.save, ...Object.values(copy).filter(Array.isArray).flat()].filter(isRow)

  const fresh = new Map<unknown, string>()
  for (const row of rows) {
    if (typeof row.id === 'string' && !fresh.has(row.id)) {
      fresh.set(row.id, mint())
    }
  }
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      const replacement = fresh.get(value)
      if (isIdField(key) && replacement !== undefined) {
        row[key] = replacement
      }
    }
  }
  return copy as T
}
