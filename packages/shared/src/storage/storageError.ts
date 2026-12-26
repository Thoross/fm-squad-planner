import { z } from 'zod'

/**
 * The five mode-neutral failure kinds. The application reacts to these, never
 * to "IndexedDB failed" or "HTTP 503".
 *
 * | kind | local | remote |
 * |---|---|---|
 * | `unavailable` | storage blocked | network down, 5xx, cold-start timeout, a wire newer than the API |
 * | `full` | browser quota exceeded | the per-user storage cap, or a body over the limit |
 * | `unauthenticated` | never | session expired |
 * | `outdated` | a stored `schema_version` newer than the code | a wire older than the API supports |
 * | `rate_limited` | never | one of the API's limits (server ADR 0023) |
 *
 * A kind one implementation never produces is not a mode leak.
 */
export const STORAGE_ERROR_KINDS = [
  'unavailable',
  'full',
  'unauthenticated',
  'outdated',
  'rate_limited',
] as const
export type StorageErrorKind = (typeof STORAGE_ERROR_KINDS)[number]

/** Which storage-cap limit a `full` met (server ADR 0022 section 4). */
export const FULL_REASONS = ['save_count', 'bytes'] as const
export type FullReason = (typeof FULL_REASONS)[number]

/** Which limit a `rate_limited` met (server ADR 0023 section 7). */
export const RATE_LIMIT_REASONS = [
  'requests',
  'batches',
  'batch_store',
  'read_bytes',
  'create_save',
  'capacity_check',
  'password_change',
  'new_account',
  'wake',
  'identity_events',
] as const
export type RateLimitReason = (typeof RATE_LIMIT_REASONS)[number]

/** Whose limit it was. */
export const RATE_LIMIT_SCOPES = ['account', 'ip', 'global'] as const
export type RateLimitScope = (typeof RATE_LIMIT_SCOPES)[number]

/** What a refusal says beyond its kind, so the application can word it. */
export interface StorageErrorDetail {
  /** On a remote `full`, and on `rate_limited`. */
  readonly reason?: FullReason | RateLimitReason | undefined
  /** On `rate_limited`. */
  readonly scope?: RateLimitScope | undefined
  /** On `rate_limited`: the seconds until the limit's window rolls. */
  readonly retryAfter?: number | undefined
}

/**
 * What both implementations reject with. `message` is for logs; the
 * application writes its own user-facing words from `kind` and `reason`.
 */
export class StorageError extends Error implements StorageErrorDetail {
  override readonly name = 'StorageError'
  readonly kind: StorageErrorKind
  readonly reason: StorageErrorDetail['reason']
  readonly scope: StorageErrorDetail['scope']
  readonly retryAfter: StorageErrorDetail['retryAfter']

  constructor(
    kind: StorageErrorKind,
    message: string,
    options?: StorageErrorDetail & { cause?: unknown },
  ) {
    super(message, options)
    this.kind = kind
    this.reason = options?.reason
    this.scope = options?.scope
    this.retryAfter = options?.retryAfter
  }
}

export function isStorageError(value: unknown): value is StorageError {
  return value instanceof StorageError
}

/**
 * The kinds the API's envelope carries. The last four are answers to one
 * request, not states of the store, so the remote implementation settles them
 * and they never reach the application as a `StorageError`:
 *
 * - `not_found`: a save that is missing or not the caller's (server ADR 0009 section 2).
 * - `key_reused`, `malformed`, `precondition_required`: a bug in the client
 *   (server ADRs 0010, 0032 and 0009 section 5).
 */
export const API_ERROR_KINDS = [
  ...STORAGE_ERROR_KINDS,
  'not_found',
  'key_reused',
  'malformed',
  'precondition_required',
] as const
export type ApiErrorKind = (typeof API_ERROR_KINDS)[number]

/**
 * The API's error body (server ADR 0009 section 2). A `reason` or `scope` this
 * build does not know is dropped, not refused: the kind alone still says what
 * to do.
 */
export const errorEnvelopeSchema = z.object({
  error: z.object({
    kind: z.enum(API_ERROR_KINDS),
    reason: z
      .enum([...FULL_REASONS, ...RATE_LIMIT_REASONS])
      .optional()
      .catch(undefined),
    scope: z.enum(RATE_LIMIT_SCOPES).optional().catch(undefined),
    message: z.string(),
  }),
})
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>
