import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Catalog lints (ADR 0016 §6.1). They read pg_catalog of a database with the
// real migrations applied, so they check the schema that will ship, not a
// fixture. TEST_DATABASE_URL is the migrated database, as a superuser.
const url = process.env.TEST_DATABASE_URL
const IDENTITY_TABLES = ['users', 'pending_identity_deletions']
const RUNTIME_ROLES = ['app', 'sweeper']

describe.skipIf(!url)('catalog lints', () => {
  let client: pg.Client

  const rowsOf = async (sql: string, params?: unknown[]) => (await client.query(sql, params)).rows

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url })
    await client.connect()
  })

  afterAll(async () => {
    await client.end()
  })

  it('every public table has RLS enabled and forced', async () => {
    const rows = await rowsOf(`
      select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and not (c.relrowsecurity and c.relforcerowsecurity)`)
    expect(rows).toEqual([])
  })

  it('every public table has at least one policy, or is an identity table', async () => {
    const rows = await rowsOf(
      `
      select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname <> all($1::text[])
        and not exists (select 1 from pg_policy p where p.polrelid = c.oid)`,
      [IDENTITY_TABLES],
    )
    expect(rows).toEqual([])
  })

  it('every table with a user_id column has exactly the owner policy', async () => {
    const rows = await rowsOf(`
      select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and exists (
          select 1 from pg_attribute a
          where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
        )
        and (
          select array_agg(p.polname::text order by p.polname::text) from pg_policy p where p.polrelid = c.oid
        ) is distinct from array['owner']`)
    expect(rows).toEqual([])
  })

  it('the runtime roles own no relation or function', async () => {
    const rows = await rowsOf(
      `
      select 'relation ' || c.relname as object
      from pg_class c join pg_roles r on r.oid = c.relowner
      where r.rolname = any($1::text[])
      union all
      select 'function ' || p.proname
      from pg_proc p join pg_roles r on r.oid = p.proowner
      where r.rolname = any($1::text[])`,
      [RUNTIME_ROLES],
    )
    expect(rows).toEqual([])
  })

  it('the runtime roles lack BYPASSRLS', async () => {
    const rows = await rowsOf(
      'select rolname from pg_roles where rolname = any($1::text[]) and rolbypassrls',
      [RUNTIME_ROLES],
    )
    expect(rows).toEqual([])
  })

  it('no public function is executable by PUBLIC', async () => {
    const rows = await rowsOf(`
      select p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('public', p.oid, 'EXECUTE')`)
    expect(rows).toEqual([])
  })

  it('every SECURITY DEFINER function sets search_path', async () => {
    const rows = await rowsOf(`
      select p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef
        and not exists (
          select 1 from unnest(coalesce(p.proconfig, '{}')) as cfg where cfg like 'search_path=%'
        )`)
    expect(rows).toEqual([])
  })

  it('the identity tables have no policies', async () => {
    const rows = await rowsOf(
      `
      select c.relname
      from pg_class c
      where c.relname = any($1::text[])
        and exists (select 1 from pg_policy p where p.polrelid = c.oid)`,
      [IDENTITY_TABLES],
    )
    expect(rows).toEqual([])
  })

  it('the identity tables have no grant to PUBLIC or to a runtime role', async () => {
    const rows = await rowsOf(
      `
      select c.relname, coalesce(r.rolname, 'PUBLIC') as grantee, a.privilege_type
      from pg_class c
        cross join lateral aclexplode(c.relacl) a
        left join pg_roles r on r.oid = a.grantee
      where c.relname = any($1::text[])
        and (a.grantee = 0 or r.rolname = any($2::text[]))`,
      [IDENTITY_TABLES, RUNTIME_ROLES],
    )
    expect(rows).toEqual([])
  })
})
