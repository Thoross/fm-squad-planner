import type { Context, ErrorHandler } from 'hono'
import type { StorageErrorKind } from '@thoross/fm-squad-planner-shared'
import type { NeonQuotaReporter } from '../db/neon-quota.js'
import type { Logger } from '../logger/index.js'

// ADR 0009 §2: every refusal that is not a typed body carries this envelope.
// The client switches on `kind` and never on the message.
//
// The shared package's StorageErrorKind holds the four mode-neutral kinds.
// The API's refusals add three it does not have yet: `not_found` (a save that
// is missing or not the caller's, ADR 0009 §2), `key_reused` (ADR 0010 §1),
// and `malformed` (ADR 0032: a body too broken to answer with a BatchResult,
// which keeps `invalid` for the BatchResult outcome). ADR 0010 moves the first
// two into the package; until a release does, all three live here.
export type ApiErrorKind = StorageErrorKind | 'not_found' | 'key_reused' | 'malformed'

export const errorEnvelope = (
  c: Context,
  status: 401 | 404 | 422 | 426 | 500 | 503,
  kind: ApiErrorKind,
  message: string,
) => c.json({ error: { kind, message } }, status)

// Missing and not-yours are the same answer, so save ids cannot be probed.
export const saveNotFound = (c: Context) => errorEnvelope(c, 404, 'not_found', 'save not found')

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
