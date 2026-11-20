// The storage cap's figures (ADR 0022 §1). Every call site reads them from
// here, so ticket 13's `limits` module (ADR 0023 §10) can take them over, with
// the rate limits, without touching a call site.
export const STORAGE_CAP = {
  // Saves per account.
  saves: 3,
  // Document bytes per account, as the server measures them (ADR 0022 §2).
  bytes: 10 * 1024 * 1024,
} as const

const KiB = 1024
const MiB = 1024 * KiB

// The largest body each route group reads (ADR 0022 §6). Probe and wake read
// no body and take no limit. Over a limit is 413.
export const BODY_LIMIT = {
  // createSave of a whole save, up to ~10 MiB, plus headroom.
  api: 12 * MiB,
  // One signed Kinde JWT about one user.
  identityEvents: 64 * KiB,
} as const

// The large-body slots (ADR 0024 §6): at most 3 large bodies are parsed at
// once on an instance, so a burst of uploads queues instead of exhausting the
// heap behind --max-old-space-size=384.
export const LARGE_BODY = {
  slots: 3,
  // A body is large when its Content-Length is over this, or unknown.
  threshold: 1 * MiB,
  // How long a large body waits for a slot before it gets 503.
  waitMs: 10_000,
  // The 503's Retry-After, in seconds.
  retryAfterSeconds: 5,
} as const
