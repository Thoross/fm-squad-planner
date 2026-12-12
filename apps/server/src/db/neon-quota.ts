import type { Pager } from '../logger/pager.js'

// ADR 0025 §4. When a Neon Free project spends its CU-hours or its public
// network transfer, Neon suspends the compute until the next billing period, and
// every connection fails with SQLSTATE 53000 (Neon's plans FAQ). The API reads
// that as `unavailable`, and an operator gets one log line saying why.

export type NeonQuotaCause = 'compute' | 'transfer'

// Postgres's `insufficient_resources`. Neon documents it as the code a
// suspended compute refuses connections with. pg puts it on the error's `code`.
const NEON_QUOTA_SQLSTATE = '53000'

// The code says the compute is suspended; only the message says which quota ran
// out, and Neon does not document that text. Seen in the wild: "Your project has
// exceeded the data transfer quota. Upgrade your plan to increase limits."
const TRANSFER = /exceeded the data transfer quota|\bDATA_TRANSFER_QUOTA_EXCEEDED\b/i

// A message that names a suspending quota is enough on its own, in case a
// driver drops the code. The active time quota is the same awake-time budget as
// compute time. The written data and logical size quotas block writes without
// suspending the compute, so they are not matched.
const NAMED_QUOTA =
  /exceeded the (compute time|active time|data transfer) quota|\b(COMPUTE_TIME|ACTIVE_TIME|DATA_TRANSFER)_QUOTA_EXCEEDED\b/i

const sqlstate = (error: Error): unknown => (error as { code?: unknown }).code

// Which quota suspended the compute, or undefined if the error is anything
// else. It follows `cause`, so a wrapped driver error is still recognised.
//
// A 53000 whose message names no quota reads as compute. ADR 0025 §4 allows only
// compute | transfer, compute is the budget a trickle exhausts, and the runbook
// step (upgrade to Launch) is the same for both.
export function neonQuotaCause(error: unknown): NeonQuotaCause | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (sqlstate(current) === NEON_QUOTA_SQLSTATE || NAMED_QUOTA.test(current.message)) {
      return TRANSFER.test(current.message) ? 'transfer' : 'compute'
    }
  }
  return undefined
}

export const NEON_QUOTA_SIGNAL = 'neon_quota_exhausted'

export const NEON_QUOTA_LOG_INTERVAL_MS = 10 * 60 * 1000

// Answers whether an error is Neon's quota refusal.
export type NeonQuotaReporter = (error: unknown) => boolean

// If the error is Neon's quota refusal, logs `neon_quota_exhausted` with its
// cause at most once per instance per 10 minutes, through the pager so the
// first line of each UTC day pages (ADR 0026 §5). The window is the line's, not
// each cause's: a switch from compute to transfer inside it waits for the next
// line. Every request still gets its answer; only the log line is rationed.
export function createNeonQuotaReporter(pager: Pager, now: () => Date): NeonQuotaReporter {
  let lastLogged: number | undefined

  return (error) => {
    const cause = neonQuotaCause(error)
    if (cause === undefined) return false

    const at = now().getTime()
    if (lastLogged === undefined || at - lastLogged >= NEON_QUOTA_LOG_INTERVAL_MS) {
      lastLogged = at
      pager.log('error', NEON_QUOTA_SIGNAL, NEON_QUOTA_SIGNAL, { kind: 'database', cause })
    }
    return true
  }
}
