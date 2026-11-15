import type { Context, ErrorHandler } from 'hono'
import type { StorageErrorKind } from '@thoross/fm-squad-planner-shared'
import type { Logger } from '../logger/index.js'

// ADR 0009 §2: every refusal that is not a typed body carries this envelope.
// The client switches on `kind` and never on the message.
export const errorEnvelope = (
  c: Context,
  status: 426 | 500 | 503,
  kind: StorageErrorKind,
  message: string,
) => c.json({ error: { kind, message } }, status)

// app.onError: anything unexpected becomes a detail-free 500. The error itself
// is never sent, and only its kind reaches the log.
export const unexpectedErrorHandler =
  (log: Logger): ErrorHandler =>
  (_error, c) => {
    log.error('unhandled error', { kind: 'unexpected' })
    return errorEnvelope(c, 500, 'unavailable', 'internal error')
  }
