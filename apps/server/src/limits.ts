// Every limit's figure, in one module (ADR 0023 §10). Call sites read from
// here and nothing inlines a figure. src/server.ts reads the environment once
// at startup (readLimits), and the app takes the result as config, so a test
// can pass figures of its own.
//
// Three figures are environment variables, so a real spike can be met with
// one `gcloud run services update --update-env-vars` and no build (ADR 0023 §2,
// §5). They live in deploy/<env>.env.yaml (ADR 0024 §8). Promoting another
// constant is one more entry in ENV_LIMITS below.

// The storage cap's figures (ADR 0022 §1).
export const STORAGE_CAP = {
  // Saves per account.
  saves: 3,
  // Document bytes per account, as the server measures them (ADR 0022 §2).
  bytes: 10 * 1024 * 1024,
} as const

const KiB = 1024
const MiB = 1024 * KiB

// A fixed window, aligned to the minute, the hour or the UTC day (ADR 0023 §9).
export type LimitWindow = 'minute' | 'hour' | 'day'

// What a 429 names (ADR 0023 §7): which limit, and whose.
export type LimitReason =
  | 'requests'
  | 'batches'
  | 'batch_store'
  | 'read_bytes'
  | 'create_save'
  | 'capacity_check'
  | 'password_change'
  | 'new_account'
  | 'wake'
  | 'identity_events'
export type LimitScope = 'account' | 'ip' | 'global'

export interface Limit {
  // The counter's name. Distinct per limit within a scope, so two limits on
  // one key whose windows start together (an hour and a day both begin at
  // midnight) never share a row. Limits in different scopes may share a name:
  // their scope keys (a users.id, 'ip:…', 'global') keep their rows apart.
  readonly name: string
  readonly reason: LimitReason
  readonly scope: LimitScope
  readonly window: LimitWindow
  // The most a window allows. One more is refused.
  readonly max: number
}

// A refused request: which limit, and the seconds until its window rolls.
export interface Refusal {
  readonly reason: LimitReason
  readonly scope: LimitScope
  readonly retryAfter: number
}

export interface Limits {
  // Per account, counted in Postgres in resolve_user's transaction (ADR 0023 §3).
  readonly requests: Limit
  readonly batches: Limit
  readonly createSave: Limit
  readonly capacityCheck: Limit
  readonly passwordChangePerHour: Limit
  readonly passwordChangePerDay: Limit
  // On resolve_user's insert branch only (ADR 0023 §2).
  readonly newAccountsPerIp: Limit
  readonly newAccounts: Limit
  // Response bytes of the save-sized reads, added after the read and checked
  // by the next (ADR 0023 §5).
  readonly readBytes: Limit
  readonly globalReadBytes: Limit
  // Live applied_batches bytes per account (ADR 0023 §4). Not windowed: rows
  // leave with ADR 0006's 24-hour purge.
  readonly batchStoreBytes: number
  // Per instance, in memory, by IP (ADR 0023 §6).
  readonly wake: Limit
  readonly identityEvents: Limit
}

const limit = (
  name: string,
  reason: LimitReason,
  scope: LimitScope,
  window: LimitWindow,
  max: number,
): Limit => ({ name, reason, scope, window, max })

export const DEFAULT_LIMITS: Limits = {
  requests: limit('requests_per_minute', 'requests', 'account', 'minute', 120),
  batches: limit('batches_per_minute', 'batches', 'account', 'minute', 60),
  createSave: limit('create_save_per_day', 'create_save', 'account', 'day', 10),
  capacityCheck: limit('capacity_check_per_hour', 'capacity_check', 'account', 'hour', 30),
  passwordChangePerHour: limit('password_change_per_hour', 'password_change', 'account', 'hour', 3),
  passwordChangePerDay: limit('password_change_per_day', 'password_change', 'account', 'day', 5),
  newAccountsPerIp: limit('new_accounts_per_day', 'new_account', 'ip', 'day', 3),
  newAccounts: limit('new_accounts_per_day', 'new_account', 'global', 'day', 50),
  readBytes: limit('read_bytes_per_day', 'read_bytes', 'account', 'day', 50 * MiB),
  globalReadBytes: limit('read_bytes_per_day', 'read_bytes', 'global', 'day', 150 * MiB),
  batchStoreBytes: 2 * MiB,
  wake: limit('wake_per_minute', 'wake', 'ip', 'minute', 6),
  identityEvents: limit('identity_events_per_minute', 'identity_events', 'ip', 'minute', 20),
}

// The windowed limits' keys: every entry of Limits that is a Limit.
type LimitKey = { [K in keyof Limits]: Limits[K] extends Limit ? K : never }[keyof Limits]

// The figures an environment may override, by variable name.
const ENV_LIMITS = {
  NEW_ACCOUNTS_PER_IP_PER_DAY: 'newAccountsPerIp',
  NEW_ACCOUNTS_PER_DAY: 'newAccounts',
  READ_BYTES_PER_DAY: 'globalReadBytes',
} as const satisfies Record<string, LimitKey>

const positiveInteger = (raw: string | undefined): number | undefined => {
  if (raw === undefined || !/^\s*\d+\s*$/.test(raw)) return undefined
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

// The figures, with each variable the environment sets to a positive integer.
// An unset or unreadable variable keeps the default. It never throws:
// invalidLimits names the unreadable ones so the boot can log them.
export function readLimits(env: NodeJS.ProcessEnv): Limits {
  const overridden = (key: LimitKey, variable: keyof typeof ENV_LIMITS): Limit => {
    const max = positiveInteger(env[variable])
    return max === undefined ? DEFAULT_LIMITS[key] : { ...DEFAULT_LIMITS[key], max }
  }
  return {
    ...DEFAULT_LIMITS,
    newAccountsPerIp: overridden('newAccountsPerIp', 'NEW_ACCOUNTS_PER_IP_PER_DAY'),
    newAccounts: overridden('newAccounts', 'NEW_ACCOUNTS_PER_DAY'),
    globalReadBytes: overridden('globalReadBytes', 'READ_BYTES_PER_DAY'),
  }
}

// The limit variables that are set but are not a positive integer.
export function invalidLimits(env: NodeJS.ProcessEnv): string[] {
  return Object.keys(ENV_LIMITS).filter(
    (variable) => env[variable] !== undefined && positiveInteger(env[variable]) === undefined,
  )
}

// When a global limit speaks up (ADR 0023 §2): a warning past this share of
// the figure, and an error at most this often while it refuses.
export const GLOBAL_LIMIT_SIGNALS = {
  nearFraction: 0.8,
  refusingEveryMs: 60 * 60 * 1000,
} as const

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
