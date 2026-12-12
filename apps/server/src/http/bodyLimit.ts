import { bodyLimit } from 'hono/body-limit'
import type { MiddlewareHandler } from 'hono'
import { errorEnvelope } from './envelope.js'

// Hono's bodyLimit() with ADR 0009's envelope (ADR 0020 §4, ADR 0022 §6). A
// declared Content-Length over the limit is refused before anything is read;
// a body without one is counted as it streams in. The client maps 413 to
// `full`, and it carries no `reason`: the storage cap's 507 does that.
export function limitBody(maxSize: number): MiddlewareHandler {
  return bodyLimit({
    maxSize,
    onError: (c) => errorEnvelope(c, 413, 'full', 'request body is too large'),
  })
}
