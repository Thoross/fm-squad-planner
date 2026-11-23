import type { Context, ErrorHandler } from 'hono'
import type { StorageErrorKind } from '@thoross/fm-squad-planner-shared'
import type { NeonQuotaReporter } from '../db/neon-quota.js'
import type { Logger } from '../logger/index.js'
import { STORAGE_CAP } from '../limits.js'
import type { FullReason } from '../services/saves/outcome.js'

// ADR 0009 §2: every refusal that is not a typed body carries this envelope.
// The client switches on `kind` and never on the message.
//
// The shared package's StorageErrorKind holds the four mode-neutral kinds.
// The API's refusals add four it does not have yet: `not_found` (a save that
// is missing or not the caller's, ADR 0009 §2), `key_reused` (ADR 0010 §1),
// `malformed` (ADR 0032: a body too broken to answer with a BatchResult,
// which keeps `invalid` for the BatchResult outcome), and `rate_limited` (ADR
// 0023 §7, which joins the mode-neutral kinds in a package release with a
// WIRE_VERSION bump), and `precondition_required` (a delete with no usable
// If-Match, ADR 0009 §5). Until releases move them, all five live here.
export type ApiErrorKind =
  | StorageErrorKind
  | 'not_found'
  | 'key_reused'
  | 'malformed'
  | 'rate_limited'
  | 'precondition_required'

// `detail` adds fields a kind defines, such as full's `reason`.
export const errorEnvelope = (
  c: Context,
  status: 401 | 404 | 413 | 422 | 426 | 428 | 429 | 500 | 503 | 507,
  kind: ApiErrorKind,
  message: string,
  detail: Record<string, string> = {},
) => c.json({ error: { kind, ...detail, message } }, status)

// 507: the storage cap (ADR 0022 §4). `reason` says which limit, so the client
// can word it; the remedy for both is to export or delete. The shared package's
// envelope type gains `reason` in a later release.
const FULL_MESSAGE: Record<FullReason, string> = {
  save_count: `this account already holds ${STORAGE_CAP.saves} saves`,
  bytes: `this account is out of space`,
}

export const storageFull = (c: Context, reason: FullReason) =>
  errorEnvelope(c, 507, 'full', FULL_MESSAGE[reason], { reason })

// Missing and not-yours are the same answer, so save ids cannot be probed.
export const saveNotFound = (c: Context) => errorEnvelope(c, 404, 'not_found', 'save not found')

// 428: a delete must name the revision it was confirmed against, so a client
// bug cannot fall back to an unconditional delete (ADR 0009 §5).
export const preconditionRequired = (c: Context) =>
  errorEnvelope(c, 428, 'precondition_required', "If-Match must name the save's revision")

// A request too broken to answer in its own terms: not a JSON object, or with
// no usable batch_id or save_id (ADR 0032).
export const malformed = (c: Context, message: string) =>
  errorEnvelope(c, 422, 'malformed', message)

// app.onError: anything unexpected becomes a detail-free 500. The error itself
// is never sent, and only its kind reaches the log.
//
// The one expected failure that arrives here is a suspended Neon (ADR 0025 §4).
// It is the ordinary 503 `unavailable`, with no word of a quota: the fix is an
// operator's, and the reporter has already logged why.
export const errorHandler =
  (log: Logger, reportNeonQuota: NeonQuotaReporter): ErrorHandler =>
  (error, c) => {
    if (reportNeonQuota(error)) {
      return errorEnvelope(c, 503, 'unavailable', 'database unavailable')
    }
    log.error('unhandled error', { kind: 'unexpected' })
    return errorEnvelope(c, 500, 'unavailable', 'internal error')
  }
