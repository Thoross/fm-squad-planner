import type { Admission } from '@/db/client.ts'
import { DEFAULT_LIMITS, type Limit, type Limits } from '@/limits.ts'

// The figures every spec runs under unless it is testing a limit.
//
// The global and per-IP limits are raised out of reach. Every spec shares one
// database and, on the real clock, one UTC day, and most send no
// CF-Connecting-IP, so under the real figures the suite would spend the day's
// 50 new accounts, and one IP's 3, within its first few files. The per-account
// limits keep their real figures: each spec's caller is a fresh account, and
// ordinary use is meant never to meet them.
const UNREACHABLE = Number.MAX_SAFE_INTEGER

export const TEST_LIMITS: Limits = {
  ...DEFAULT_LIMITS,
  newAccountsPerIp: { ...DEFAULT_LIMITS.newAccountsPerIp, max: UNREACHABLE },
  newAccounts: { ...DEFAULT_LIMITS.newAccounts, max: UNREACHABLE },
  globalReadBytes: { ...DEFAULT_LIMITS.globalReadBytes, max: UNREACHABLE },
}

// One limit with another figure.
export const withMax = (limit: Limit, max: number): Limit => ({ ...limit, max })

// resolve_user's admission under TEST_LIMITS, on the real clock, with no IP and
// no account limits.
export const testAdmission = (overrides: Partial<Admission> = {}): Admission => ({
  at: new Date(),
  ip: undefined,
  newAccountsPerIp: TEST_LIMITS.newAccountsPerIp,
  newAccounts: TEST_LIMITS.newAccounts,
  accountLimits: [],
  ...overrides,
})
