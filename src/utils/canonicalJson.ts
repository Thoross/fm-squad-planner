// A JSON value's one serialisation: object keys sorted at every depth, array
// order kept, no whitespace. Two values that differ only in key order serialise
// identically, which is what a request hash needs (ADR 0010 §1).
const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    )
  }
  return value
}

export const canonicalJson = (value: unknown): string => JSON.stringify(sortKeys(value))
