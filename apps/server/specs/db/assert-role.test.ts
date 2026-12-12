import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { assertSafeRole, roleViolations } from '@/db/assert-role.ts'

// ADR 0016 §1. TEST_DATABASE_URL is a superuser (localhost) and creates a
// throwaway role with BYPASSRLS to prove the assertion refuses it.
// APP_DATABASE_URL is the app role, which must pass.
const adminUrl = process.env.TEST_DATABASE_URL
const appUrl = process.env.APP_DATABASE_URL
const isLocal =
  adminUrl !== undefined && ['localhost', '127.0.0.1'].includes(new URL(adminUrl).hostname)
const roleName = `assert_bypass_${Math.random().toString(36).slice(2, 10)}`
const rolePassword = `pw_${Math.random().toString(36).slice(2)}`

describe.skipIf(!isLocal)('startup assertion', () => {
  let admin: pg.Client
  let bypassDb: Db

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl })
    await admin.connect()
    await admin.query(`create role ${roleName} login bypassrls password '${rolePassword}'`)
    const url = new URL(adminUrl!)
    url.username = roleName
    url.password = rolePassword
    bypassDb = createDb(url.toString())
  })

  afterAll(async () => {
    await bypassDb.close()
    await admin.query(`drop role if exists ${roleName}`)
    await admin.end()
  })

  it('reports BYPASSRLS on a role that has it', async () => {
    const violations = await roleViolations(bypassDb)
    expect(violations).toContain(`${roleName} has BYPASSRLS`)
  })

  it('refuses to start under that role', async () => {
    await expect(assertSafeRole(bypassDb)).rejects.toThrow(/unsafe database role/)
  })
})

describe.skipIf(!appUrl)('startup assertion as the app role', () => {
  let db: Db

  beforeAll(() => {
    db = createDb(appUrl!)
  })

  afterAll(async () => {
    await db.close()
  })

  it('passes for the app role', async () => {
    await expect(roleViolations(db)).resolves.toEqual([])
  })
})

// The branches a real role cannot easily reach (a missing pg_roles row, a
// privileged membership CI's Postgres does not have) run against a fake Db.
const dbReturning = (rows: unknown[]): Db => ({
  withUser: async () => {
    throw new Error('not used')
  },
  withAnonymous: async (fn) => fn({ query: async () => ({ rows }) as never }),
  resolveUser: async () => {
    throw new Error('not used')
  },
  close: async () => {},
})

describe('roleViolations on a fake role row', () => {
  const safe = {
    rolname: 'app',
    rolbypassrls: false,
    owns_relation: false,
    privileged_memberships: [],
  }

  it('reports a role missing from pg_roles', async () => {
    await expect(roleViolations(dbReturning([]))).resolves.toEqual([
      'the connected role was not found in pg_roles',
    ])
  })

  it('reports every violation, each prefixed with the role name', async () => {
    const row = {
      ...safe,
      rolbypassrls: true,
      owns_relation: true,
      privileged_memberships: ['neon_superuser', 'pg_read_all_data'],
    }
    await expect(roleViolations(dbReturning([row]))).resolves.toEqual([
      'app has BYPASSRLS',
      'app owns a relation',
      'app is a member of neon_superuser',
      'app is a member of pg_read_all_data',
    ])
  })

  it('reports nothing for a safe role', async () => {
    await expect(roleViolations(dbReturning([safe]))).resolves.toEqual([])
    await expect(assertSafeRole(dbReturning([safe]))).resolves.toBeUndefined()
  })
})
