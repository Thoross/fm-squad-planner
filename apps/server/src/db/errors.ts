// Classifying the Postgres errors the write path maps to outcomes.
//
// A foreign-key failure is how a create under a parent deleted elsewhere, or
// under another user's parent, reaches the handler (ADR 0006, ADR 0016 §5),
// and it becomes `gone`. Postgres 18 raises a RESTRICT violation as
// restrict_violation (23001) rather than foreign_key_violation (23503), so
// both count.

const FOREIGN_KEY_SQLSTATES: ReadonlySet<unknown> = new Set(['23503', '23001'])

export const isForeignKeyViolation = (error: unknown): boolean =>
  error instanceof Error && FOREIGN_KEY_SQLSTATES.has((error as { code?: unknown }).code)

// A primary-key collision on insert. createSave reads it as an id held by
// another user: row-level security hid the row from the caller's own lookup, so
// the insert is the first thing to meet it (ADR 0006, Consequences). Other
// unique violations are not this: Group B refuses those first, so one reaching
// here is a package bug, and it stays a 500.
export const isPrimaryKeyViolation = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false
  const { code, constraint } = error as { code?: unknown; constraint?: unknown }
  return code === '23505' && typeof constraint === 'string' && constraint.endsWith('_pkey')
}
