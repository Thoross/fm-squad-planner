import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vite-plus/test'
import { DEFAULT_LIMITS, invalidLimits, readLimits } from '@/limits.ts'

const MiB = 1024 * 1024

describe('readLimits', () => {
  it('holds ADR 0023’s figures when the environment sets none', () => {
    const limits = readLimits({})
    expect(limits).toEqual(DEFAULT_LIMITS)
    expect(limits.newAccountsPerIp.max).toBe(3)
    expect(limits.newAccounts.max).toBe(50)
    expect(limits.globalReadBytes.max).toBe(150 * MiB)
    expect(limits.requests.max).toBe(120)
    expect(limits.batches.max).toBe(60)
    expect(limits.createSave.max).toBe(10)
    expect(limits.capacityCheck.max).toBe(30)
    expect(limits.readBytes.max).toBe(50 * MiB)
    expect(limits.batchStoreBytes).toBe(2 * MiB)
    expect(limits.wake.max).toBe(6)
  })

  it('takes each of the three operational figures from its variable', () => {
    const limits = readLimits({
      NEW_ACCOUNTS_PER_IP_PER_DAY: '5',
      NEW_ACCOUNTS_PER_DAY: '80',
      READ_BYTES_PER_DAY: String(200 * MiB),
    })
    expect(limits.newAccountsPerIp).toEqual({ ...DEFAULT_LIMITS.newAccountsPerIp, max: 5 })
    expect(limits.newAccounts).toEqual({ ...DEFAULT_LIMITS.newAccounts, max: 80 })
    expect(limits.globalReadBytes).toEqual({ ...DEFAULT_LIMITS.globalReadBytes, max: 200 * MiB })
    // The per-account read budget is a constant, not the global variable.
    expect(limits.readBytes).toEqual(DEFAULT_LIMITS.readBytes)
  })

  it.each(['', 'ten', '-1', '0', '1.5', '99999999999999999999'])(
    'keeps the default for an unreadable value (%j)',
    (raw) => {
      expect(readLimits({ NEW_ACCOUNTS_PER_DAY: raw }).newAccounts).toEqual(
        DEFAULT_LIMITS.newAccounts,
      )
    },
  )

  it('gives every limit a counter name of its own within its scope', () => {
    const keys = Object.values(DEFAULT_LIMITS)
      .filter((l) => typeof l === 'object')
      .map((l) => `${l.scope}/${l.name}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('invalidLimits', () => {
  it('names nothing when the variables are unset or readable', () => {
    expect(invalidLimits({})).toEqual([])
    expect(invalidLimits({ NEW_ACCOUNTS_PER_DAY: '50' })).toEqual([])
  })

  it('names each variable that is set but unreadable', () => {
    expect(invalidLimits({ NEW_ACCOUNTS_PER_DAY: 'lots', READ_BYTES_PER_DAY: '0' })).toEqual([
      'NEW_ACCOUNTS_PER_DAY',
      'READ_BYTES_PER_DAY',
    ])
  })
})

describe('deploy/<env>.env.yaml', () => {
  it.each(['staging', 'prod'])('%s sets each limit variable to its default', async (env) => {
    const yaml = await readFile(new URL(`../deploy/${env}.env.yaml`, import.meta.url), 'utf8')
    const values = Object.fromEntries(
      [...yaml.matchAll(/^([A-Z_]+):\s*["'](\d+)["']\s*$/gm)].map((m) => [m[1], m[2]]),
    )
    expect(readLimits(values)).toEqual(DEFAULT_LIMITS)
    expect(Object.keys(values).sort()).toEqual(
      ['NEW_ACCOUNTS_PER_DAY', 'NEW_ACCOUNTS_PER_IP_PER_DAY', 'READ_BYTES_PER_DAY'].sort(),
    )
  })
})
