import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { testAdmission } from '../fixtures/limits.ts'
import { createDb, type Db } from '@/db/client.ts'

// lock_account (ADR 0022 §5, ADR 0023 §4, ADR 0016 §2): the account lock that
// serialises one account's growing writes, called the way the API calls it.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL

describe.skipIf(!appUrl || !ownerUrl || !sweeperUrl)('lock_account', () => {
  let db: Db
  let owner: pg.Client
  const subjects: string[] = []

  const newUser = async (): Promise<string> => {
    const subject = `kp_${randomUUID()}`
    subjects.push(subject)
    const resolution = await db.resolveUser(subject, testAdmission())
    if (resolution.kind !== 'user') throw new Error('no account')
    return resolution.userId
  }

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  afterAll(async () => {
    await owner.query('delete from users where subject = any($1::text[])', [subjects])
    await owner.end()
    await db.close()
  })

  it('is a SECURITY DEFINER function with a fixed search_path that returns nothing', async () => {
    const { rows } = await owner.query(
      `select p.prosecdef, p.proconfig, pg_get_function_result(p.oid) as result
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'lock_account'`,
    )
    expect(rows).toEqual([
      { prosecdef: true, proconfig: ['search_path=pg_catalog, public'], result: 'void' },
    ])
  })

  it('is executable by app and not by sweeper', async () => {
    const { rows } = await owner.query(
      `select has_function_privilege('app', 'lock_account()', 'EXECUTE') as app,
              has_function_privilege('sweeper', 'lock_account()', 'EXECUTE') as sweeper`,
    )
    expect(rows).toEqual([{ app: true, sweeper: false }])
  })

  it("holds the caller's users row until the transaction ends, and no other", async () => {
    const caller = await newUser()
    const other = await newUser()

    const held = await db.withUser(caller, async (tx) => {
      await tx.query('select lock_account()')
      const probe = async (id: string) => {
        await owner.query('begin')
        try {
          await owner.query('select 1 from users where id = $1 for update nowait', [id])
          return 'free'
        } catch (error) {
          return (error as { code?: string }).code
        } finally {
          await owner.query('rollback')
        }
      }
      return { caller: await probe(caller), other: await probe(other) }
    })

    // 55P03: lock_not_available.
    expect(held).toEqual({ caller: '55P03', other: 'free' })
    const after = await owner.query('select 1 from users where id = $1 for update nowait', [caller])
    expect(after.rows).toHaveLength(1)
  })

  it('locks nothing when no user is set', async () => {
    await expect(db.withAnonymous((tx) => tx.query('select lock_account()'))).resolves.toBeDefined()
  })
})
