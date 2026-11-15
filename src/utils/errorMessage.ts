// The text of a thrown value, for a log line or a wrapped error. Anything can be
// thrown, so a non-Error is stringified rather than dropped.
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)
