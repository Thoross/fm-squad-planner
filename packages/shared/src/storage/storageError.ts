import { z } from 'zod'

/**
 * The four mode-neutral failure kinds. The application reacts to these, never
 * to "IndexedDB failed" or "HTTP 503".
 *
 * | kind | local | remote |
 * |---|---|---|
 * | `unavailable` | storage blocked | network down, 5xx, cold-start timeout, a wire newer than the API |
 * | `full` | browser quota exceeded | the per-user storage cap, or a body over the limit |
 * | `unauthenticated` | never | session expired |
 * | `outdated` | a stored `schema_version` newer than the code | a wire older than the API supports |
 *
 * A kind one implementation never produces is not a mode leak.
 */
export const STORAGE_ERROR_KINDS = ['unavailable', 'full', 'unauthenticated', 'outdated'] as const
export type StorageErrorKind = (typeof STORAGE_ERROR_KINDS)[number]
export const storageErrorKindSchema = z.enum(STORAGE_ERROR_KINDS)

/**
 * What both implementations reject with. `message` is for logs; the
 * application writes its own user-facing words from `kind`.
 */
export class StorageError extends Error {
  override readonly name = 'StorageError'
  readonly kind: StorageErrorKind

  constructor(kind: StorageErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.kind = kind
  }
}

export function isStorageError(value: unknown): value is StorageError {
  return value instanceof StorageError
}

/** The API's error body: `{ "error": { "kind", "message" } }` (server ADR 0009 section 2). */
export const errorEnvelopeSchema = z.object({
  error: z.object({ kind: storageErrorKindSchema, message: z.string() }),
})
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>
