import pg from 'pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createDb, type Db } from '@/db/client.ts'
import { isForeignKeyViolation } from '@/db/errors.ts'
import { failure } from '../fixtures/failure.ts'
import { createUser, deleteUsers, GRAPH_TABLES, seedSaveGraph } from '../fixtures/saveGraph.ts'

// The cross-user matrix (ADR 0016 §6.2), generated from the catalog rather
// than hand-listed: every public table with a user_id column is a user table,
// and each gets the same attacks. Users A and B each own a whole save graph,
// written as the owner role. The attacks run as the app role, as A.
//
// TEST_DATABASE_URL is the migrated database as a superuser; APP_DATABASE_URL
// is the same database as app.
const ownerUrl = process.env.TEST_DATABASE_URL
const appUrl = process.env.APP_DATABASE_URL
const enabled = Boolean(ownerUrl && appUrl)

interface UserTable {
  name: string
  // Whether an FK other than users' pins user_id to a parent row.
  hasOwnedParent: boolean
}

const discoverUserTables = async (url: string): Promise<UserTable[]> => {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    const { rows } = await client.query<{ name: string; has_owned_parent: boolean }>(`
      select c.relname as name,
        exists (
          select 1 from pg_constraint k
          where k.conrelid = c.oid and k.contype = 'f'
            and k.confrelid <> 'public.users'::regclass
            and a.attnum = any(k.conkey)
        ) as has_owned_parent
      from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname`)
    return rows.map((row) => ({ name: row.name, hasOwnedParent: row.has_owned_parent }))
  } finally {
    await client.end()
  }
}

const userTables = enabled ? await discoverUserTables(ownerUrl!) : []

describe.skipIf(!enabled)('the cross-user matrix', () => {
  let owner: pg.Client
  let db: Db

  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    db = createDb(appUrl!)
  })

  afterAll(async () => {
    await db.close()
    await owner.end()
  })

  it('finds the user tables in the catalog, and the fixture writes a row to each', () => {
    expect(userTables.map((table) => table.name)).toEqual([...GRAPH_TABLES].sort())
  })

  describe.each(userTables)('$name', ({ name, hasOwnedParent }) => {
    const table = pg.escapeIdentifier(name)
    let userA: string
    let userB: string

    // One row of the table as JSON, read as the owner so RLS does not hide it.
    const rowOf = async (userId: string): Promise<Record<string, unknown>> => {
      const { rows } = await owner.query<{ row: Record<string, unknown> }>(
        `select row_to_json(t) as row from ${table} t where user_id = $1 limit 1`,
        [userId],
      )
      expect(rows, `the fixture wrote no ${name} row`).toHaveLength(1)
      return rows[0]!.row
    }

    const insertAs = (userId: string | undefined, row: Record<string, unknown>) => {
      const sql = `insert into ${table} select * from json_populate_record(null::${table}, $1::json)`
      return userId === undefined
        ? db.withAnonymous((tx) => tx.query(sql, [row]))
        : db.withUser(userId, (tx) => tx.query(sql, [row]))
    }

    const ownedCount = async (userId: string): Promise<number> => {
      const { rows } = await owner.query<{ n: number }>(
        `select count(*)::int as n from ${table} where user_id = $1`,
        [userId],
      )
      return rows[0]!.n
    }

    beforeEach(async () => {
      userA = await createUser(owner)
      userB = await createUser(owner)
      await seedSaveGraph(owner, userA)
      await seedSaveGraph(owner, userB)
    })

    afterEach(async () => {
      await deleteUsers(owner, [userA, userB])
    })

    it("A's SELECT sees A's rows and none of B's", async () => {
      const { rows } = await db.withUser(userA, (tx) =>
        tx.query<{ user_id: string }>(`select user_id from ${table}`),
      )
      expect(rows.length).toBeGreaterThan(0)
      expect(new Set(rows.map((row) => row.user_id))).toEqual(new Set([userA]))
    })

    it("A's UPDATE and DELETE of B's rows touch zero rows", async () => {
      const updated = await db.withUser(userA, (tx) =>
        tx.query(`update ${table} set user_id = user_id where user_id = $1`, [userB]),
      )
      const deleted = await db.withUser(userA, (tx) =>
        tx.query(`delete from ${table} where user_id = $1`, [userB]),
      )
      expect(updated.rowCount).toBe(0)
      expect(deleted.rowCount).toBe(0)
      expect(await ownedCount(userB)).toBeGreaterThan(0)
    })

    it("A cannot hand one of A's rows to B", async () => {
      const error = await failure(
        db.withUser(userA, (tx) =>
          tx.query(`update ${table} set user_id = $1 where user_id = $2`, [userB, userA]),
        ),
      )
      expect(error).toMatchObject({ code: '42501' })
    })

    it("A's INSERT naming B's user_id is refused", async () => {
      const row = { ...(await rowOf(userA)), user_id: userB }
      const before = await ownedCount(userB)
      expect(await failure(insertAs(userA, row))).toMatchObject({ code: '42501' })
      expect(await ownedCount(userB)).toBe(before)
    })

    it.skipIf(!hasOwnedParent)(
      "A's INSERT under B's parent is refused as an FK violation",
      async () => {
        // B's row, re-owned by A. Its parent references still point into B's
        // graph. Both users' rows in this table go first, so no primary or
        // unique key can collide and the composite FK is what refuses it.
        const row = { ...(await rowOf(userB)), user_id: userA }
        await owner.query(`delete from ${table} where user_id = any($1::uuid[])`, [[userA, userB]])
        const error = await failure(insertAs(userA, row))
        expect(isForeignKeyViolation(error), String(error)).toBe(true)
        expect(await ownedCount(userA)).toBe(0)
      },
    )

    it('with app.user_id unset, sees nothing and changes nothing', async () => {
      const read = await db.withAnonymous((tx) =>
        tx.query<{ n: number }>(`select count(*)::int as n from ${table}`),
      )
      const updated = await db.withAnonymous((tx) =>
        tx.query(`update ${table} set user_id = user_id`),
      )
      const deleted = await db.withAnonymous((tx) => tx.query(`delete from ${table}`))
      expect(read.rows[0]!.n).toBe(0)
      expect(updated.rowCount).toBe(0)
      expect(deleted.rowCount).toBe(0)
      const row = await rowOf(userA)
      expect(await failure(insertAs(undefined, row))).toMatchObject({ code: '42501' })
    })
  })
})
