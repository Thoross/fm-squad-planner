import { Hono } from 'hono'
import type { TokenVerifier } from '../auth/verifier.js'
import type { Db } from '../db/client.js'
import type { NeonQuotaReporter } from '../db/neon-quota.js'
import type { Logger } from '../logger/index.js'
import { createIdentityEvents } from '../services/identity-events/index.js'
import { createWake } from '../services/wake/index.js'
import type { AppConfig } from './config.js'
import { corsGuard } from './cors.js'
import { originCheck } from './origin-check.js'
import { noStore } from './noStore.js'
import { wireCheck } from './wire.js'
import { bareNotFound } from '../utils/notFound.js'
import type { ApiEnv, AuthedEnv } from './env.js'
import { bearerAuth } from './auth.js'
import { createIpCounter, ipFailureLimit, ipLimit } from './ip-limit.js'
import type { RateLimiting } from './rate-limit.js'
import { BODY_LIMIT } from '../limits.js'
import { limitBody } from './bodyLimit.js'
import { largeBodySlots } from './largeBody.js'

// Each route group is a sub-app with its own middleware stack, in ADR 0020 §3's
// order. A step is skipped because of where a group is mounted, never because a
// middleware checks the path. The probe has no group: it is mounted bare in
// app.ts so that it runs with no stack at all (ADR 0011).

// wake: origin check → CORS → per-IP limit → handler (ADR 0009, ADR 0011,
// ADR 0023 §6). CORS comes first, so the browser can read a 429. It reads no
// body, so it takes no body limit and no large-body slot (ADR 0022 §6).
export const createWakeGroup = (
  db: Db,
  log: Logger,
  config: AppConfig,
  reportNeonQuota: NeonQuotaReporter,
  limiting: RateLimiting,
) => {
  const wake = new Hono<ApiEnv>()
  wake.use(
    '*',
    noStore,
    originCheck(config.originSecrets),
    corsGuard(config.allowedOrigins),
    ipLimit(limiting.limits.wake, limiting.now),
  )
  wake.route('/', createWake(db, log, reportNeonQuota))
  // Terminal: an unmatched method or path ends here, so it never reaches the
  // API group's stack below. Without this, POST /v1/wake would get the wire check.
  wake.all('*', (c) => bareNotFound(c))
  return wake
}

// identity events: origin check → failed-verification limit → body limit →
// handler, which verifies Kinde's JWT (ADR 0020 §3, ADR 0023 §8). No CORS, no
// FMSP-Wire, no bearer. The 64 KiB limit sits under the large-body threshold,
// so no request here needs a slot.
export const createIdentityEventsGroup = (
  db: Db,
  log: Logger,
  config: AppConfig,
  verifier: TokenVerifier | undefined,
  limiting: RateLimiting,
) => {
  const failures = createIpCounter(limiting.limits.identityEvents, limiting.now)
  const events = new Hono<ApiEnv>()
  events.use(
    '*',
    noStore,
    originCheck(config.originSecrets),
    ipFailureLimit(failures),
    limitBody(BODY_LIMIT.identityEvents),
  )
  events.route('/', createIdentityEvents(db, verifier, failures, log, limiting.now))
  events.all('*', (c) => bareNotFound(c))
  return events
}

// API: origin check → CORS → FMSP-Wire → bearer + resolve_user + count limits
// → body limit → large-body slot → handler (ADR 0023 §8). The body steps run
// after the session, so an oversized body with no token gets 401 and a
// stranger cannot hold a slot. The count limits run before the body steps, so
// an over-limit request is refused before its body is read or waits for a
// slot. The limit runs before the slot, so a body over 12 MiB is refused at
// once instead of waiting for a slot first.
//
// Each call makes its own slots: one API group, so one set, per instance.
export const createApiGroup = (
  config: AppConfig,
  db: Db,
  verifier: TokenVerifier | undefined,
  limiting: RateLimiting,
) => {
  const api = new Hono<AuthedEnv>()
  api.use(
    '*',
    noStore,
    originCheck(config.originSecrets),
    corsGuard(config.allowedOrigins),
    wireCheck(),
    bearerAuth(verifier, db, limiting),
    limitBody(BODY_LIMIT.api),
    largeBodySlots(),
  )
  return api
}
