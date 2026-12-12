import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'

// Catalog lints (ADR 0016 §6.1). They read pg_catalog of a database with the
// real migrations applied, so they check the schema that will ship, not a
// fixture. TEST_DATABASE_URL is the migrated database, as a superuser.
const url = process.env.TEST_DATABASE_URL
// The identity-shaped tables: RLS forced, no policies, no grants (ADR 0016 §5).
// rate_counters takes that shape because IP and global rows have no owner
// (ADR 0023 §9).
const IDENTITY_TABLES = ['users', 'pending_identity_deletions', 'rate_counters']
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

  it('every owner policy is for all commands, to app, keyed on user_id = app_user_id()', async () => {
    const rows = await rowsOf(`
      select c.relname, p.polcmd, p.polroles::regrole[]::text[] as roles,
        pg_get_expr(p.polqual, p.polrelid) as using_expr,
        pg_get_expr(p.polwithcheck, p.polrelid) as check_expr
      from pg_policy p join pg_class c on c.oid = p.polrelid
      where p.polname = 'owner'
        and not (
          p.polcmd = '*' and p.polpermissive
          and p.polroles::regrole[]::text[] = array['app']
          and pg_get_expr(p.polqual, p.polrelid) = '(user_id = app_user_id())'
          and pg_get_expr(p.polwithcheck, p.polrelid) = '(user_id = app_user_id())'
        )`)
    expect(rows).toEqual([])
  })

  // The privileges each runtime role holds on each public table, other than the
  // identity tables (covered below) and the migrator's own bookkeeping.
  const tablePrivileges = () =>
    rowsOf(
      `
      select c.relname as table,
        exists (
          select 1 from pg_attribute a
          where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
        ) as user_owned,
        r.rolname as role,
        array(
          select p from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
          where has_table_privilege(r.oid, c.oid, p)
        ) as privileges
      from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        cross join pg_roles r
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname <> all($1::text[]) and c.relname <> 'schema_migrations'
        and r.rolname = any($2::text[])
      order by 1, 3`,
      [IDENTITY_TABLES, RUNTIME_ROLES],
    )

  it('app holds exactly the four DML grants on every user table, and select only elsewhere', async () => {
    const wrong = (await tablePrivileges()).filter(
      (row) =>
        row.role === 'app' &&
        row.privileges.join(',') !== (row.user_owned ? 'SELECT,INSERT,UPDATE,DELETE' : 'SELECT'),
    )
    expect(wrong).toEqual([])
  })

  it('sweeper holds no privilege on any user or catalogue table', async () => {
    const wrong = (await tablePrivileges()).filter(
      (row) => row.role === 'sweeper' && row.privileges.length > 0,
    )
    expect(wrong).toEqual([])
  })

  it('every catalogue table has exactly a select policy to app using (true)', async () => {
    const rows = await rowsOf(
      `
      select c.relname,
        array(
          select p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':'
            || coalesce(pg_get_expr(p.polqual, p.polrelid), '')
          from pg_policy p where p.polrelid = c.oid
        ) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname <> all($1::text[]) and c.relname <> 'schema_migrations'
        and not exists (
          select 1 from pg_attribute a
          where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
        )`,
      [IDENTITY_TABLES],
    )
    // ADR 0002's six catalogue tables: the only tables with no user_id.
    expect(rows.length).toBe(6)
    const wrong = rows.filter((row) => row.policies.join() !== 'catalogue_read:r:{app}:true')
    expect(wrong).toEqual([])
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

  // ADR 0023 §9 and ADR 0016 §2 as amended: the counters are reached only
  // through these, and only app may call them.
  it.each([
    'hit_limits(text[], text[], text[], bigint[], timestamptz)',
    'add_read_bytes(text, bigint, timestamptz)',
    'resolve_user(text, text, timestamptz, text, bigint, text, bigint)',
  ])('%s is executable by app and not by sweeper', async (signature) => {
    const rows = await rowsOf(
      `select has_function_privilege('app', $1::regprocedure, 'EXECUTE') as app,
              has_function_privilege('sweeper', $1::regprocedure, 'EXECUTE') as sweeper`,
      [signature],
    )
    expect(rows).toEqual([{ app: true, sweeper: false }])
  })

  it('the counter purge is callable by neither runtime role', async () => {
    const rows = await rowsOf(
      `select r.rolname from pg_roles r
        where r.rolname = any($1::text[])
          and has_function_privilege(r.oid, 'purge_rate_counters()'::regprocedure, 'EXECUTE')`,
      [RUNTIME_ROLES],
    )
    expect(rows).toEqual([])
  })
})
