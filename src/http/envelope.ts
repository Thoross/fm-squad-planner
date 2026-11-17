import type { Context, ErrorHandler } from 'hono'
import type { StorageErrorKind } from '@thoross/fm-squad-planner-shared'
import type { NeonQuotaReporter } from '../db/neon-quota.js'
import type { Logger } from '../logger/index.js'

// ADR 0009 §2: every refusal that is not a typed body carries this envelope.
// The client switches on `kind` and never on the message.
export const errorEnvelope = (
  c: Context,
  status: 401 | 426 | 500 | 503,
  kind: StorageErrorKind,
  message: string,
) => c.json({ error: { kind, message } }, status)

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
