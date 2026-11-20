// The storage cap's figures (ADR 0022 §1). Every call site reads them from
// here, so ticket 13's `limits` module (ADR 0023 §10) can take them over, with
// the rate limits, without touching a call site.
export const STORAGE_CAP = {
  // Saves per account.
  saves: 3,
  // Document bytes per account, as the server measures them (ADR 0022 §2).
  bytes: 10 * 1024 * 1024,
} as const
