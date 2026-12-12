import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { testAdmission } from '../fixtures/limits.ts'

// resolve_user (ADR 0016 §2, ADR 0014 steps 2 and 3), called the way the API
// calls it: through the data layer, as the app role. The superuser connection
// only arranges and inspects identity rows, which app cannot read.
const appUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL

// The caller's users.id, or null for no account.
const resolve = async (db: Db, subject: string): Promise<string | null> => {
  const resolution = await db.resolveUser(subject, testAdmission())
  return resolution.kind === 'user' ? resolution.userId : null
}

describe.skipIf(!appUrl || !ownerUrl)('resolve_user as the app role', () => {
  let db: Db
  let owner: pg.Client
  const subjects: string[] = []

  const subject = () => {
    const s = `kp_${randomUUID()}`
    subjects.push(s)
    return s
  }
  const rowsFor = async (s: string) =>
    (await owner.query('select id from users where subject = $1', [s])).rows as { id: string }[]
  const putInOutbox = (s: string) =>
    owner.query(
      'insert into pending_identity_deletions (subject, requested_at) values ($1, now())',
      [s],
    )

  beforeAll(async () => {
    db = createDb(appUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
  })

  afterAll(async () => {
    await owner.query('delete from users where subject = any($1)', [subjects])
    await owner.query('delete from pending_identity_deletions where subject = any($1)', [subjects])
    await owner.end()
    await db.close()
  })

  it('creates the mirror row on first sight and returns its id', async () => {
    const s = subject()
    const id = await resolve(db, s)
    expect(await rowsFor(s)).toEqual([{ id }])
  })

  it('returns the same id on every later call, with still one row', async () => {
    const s = subject()
    const first = await resolve(db, s)
    expect(await resolve(db, s)).toBe(first)
    expect(await resolve(db, s)).toBe(first)
    expect(await rowsFor(s)).toHaveLength(1)
  })

  it('makes one row when the same new subject is resolved concurrently', async () => {
    const s = subject()
    const ids = await Promise.all([resolve(db, s), resolve(db, s), resolve(db, s)])
    expect(new Set(ids).size).toBe(1)
    expect(await rowsFor(s)).toEqual([{ id: ids[0] }])
  })

  it('returns null for a subject in the deletion outbox, and creates no row', async () => {
    const s = subject()
    await putInOutbox(s)
    expect(await resolve(db, s)).toBeNull()
    expect(await rowsFor(s)).toEqual([])
  })

  it('returns null for an outbox subject even while its old row still exists', async () => {
    const s = subject()
    await resolve(db, s)
    await putInOutbox(s)
    expect(await resolve(db, s)).toBeNull()
  })

  it('returns null for an empty subject, and creates no row', async () => {
    expect(await resolve(db, '')).toBeNull()
    expect(await rowsFor('')).toEqual([])
  })

  it('runs outside any user scope', async () => {
    // The call is its own transaction: nothing of it is left for the next one.
    await resolve(db, subject())
    const { rows } = await db.withAnonymous((tx) => tx.query('select app_user_id() as id'))
    expect(rows[0]).toEqual({ id: null })
  })
})

describe.skipIf(!sweeperUrl)('resolve_user as the sweeper role', () => {
  it('is not executable', async () => {
    const db = createDb(sweeperUrl!)
    try {
      await expect(resolve(db, `kp_${randomUUID()}`)).rejects.toMatchObject({ code: '42501' })
    } finally {
      await db.close()
    }
  })
})
