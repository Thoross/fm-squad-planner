// Applies the SQL files in migrations/ to the database, as the owner role.
//
// Connects with the direct (unpooled) URL: session-level advisory locks and
// multi-statement migrations do not survive PgBouncer transaction mode.
// See the neon-postgres skill, "Pooled vs direct connections".

import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import pg from 'pg'

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url))

// Arbitrary, fixed key for pg_advisory_lock. Two concurrent runs serialise on it.
const MIGRATION_LOCK_KEY = 7270011

// Roles the API and sweep job connect as. The runner must never run as either.
const RUNTIME_ROLES = ['app', 'sweeper']

const FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/
const NO_TRANSACTION_MARKER = '-- migrate: no-transaction'

// Bookkeeping lives in the database it describes. It holds no user data, but the
// catalog lints (ADR 0016 §6.1) require RLS enabled and forced on every table, so
// it is locked down the same way. No role other than the owner has any grant on it.
const BOOKKEEPING_SQL = `
create table if not exists schema_migrations (
  name       text primary key,
  checksum   text not null,
  applied_at timestamptz not null default now()
);
alter table schema_migrations enable row level security;
alter table schema_migrations force row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'schema_migrations') then
    execute format('create policy owner_only on schema_migrations to %I using (true) with check (true)', current_user);
  end if;
end $$;
`

export interface MigrationFile {
  name: string
  sql: string
  checksum: string
  transactional: boolean
}

export class MigrationError extends Error {
  override name = 'MigrationError'
}

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

// Reads migrations/ in filename order. Names must be NNNN_description.sql, so the
// sort order is the apply order.
export const loadMigrations = async (dir: string = MIGRATIONS_DIR): Promise<MigrationFile[]> => {
  const names = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort()
  const migrations: MigrationFile[] = []
  for (const name of names) {
    if (!FILE_PATTERN.test(name)) {
      throw new MigrationError(`${name} does not match NNNN_description.sql`)
    }
    const sql = await readFile(path.join(dir, name), 'utf8')
    migrations.push({
      name,
      sql,
      checksum: sha256(sql),
      transactional: !sql.startsWith(NO_TRANSACTION_MARKER),
    })
  }
  return migrations
}

// Refuses a pooled host. Neon's pooled hostnames carry the `-pooler` suffix.
export const assertDirectUrl = (url: string): void => {
  const host = new URL(url).hostname
  if (host.includes('-pooler')) {
    throw new MigrationError(
      'the migration URL points at a pooled host (-pooler); use the direct URL',
    )
  }
}

export const assertNotRuntimeRole = (currentUser: string): void => {
  if (RUNTIME_ROLES.includes(currentUser)) {
    throw new MigrationError(`refusing to migrate as runtime role "${currentUser}"`)
  }
}

// Checks the database against the files before anything new is applied. Any
// applied file that is missing or edited stops the run.
export const planMigrations = (
  files: MigrationFile[],
  applied: Map<string, string>,
): MigrationFile[] => {
  const byName = new Map(files.map((file) => [file.name, file]))
  for (const [name, checksum] of applied) {
    const file = byName.get(name)
    if (!file) throw new MigrationError(`${name} was applied but is missing from migrations/`)
    if (file.checksum !== checksum) {
      throw new MigrationError(`${name} was edited after it was applied`)
    }
  }
  const pending = files.filter((file) => !applied.has(file.name))
  // A new file sorting before an applied one would run out of order.
  const lastApplied = [...applied.keys()].sort().at(-1)
  if (lastApplied !== undefined) {
    const late = pending.find((file) => file.name < lastApplied)
    if (late) {
      throw new MigrationError(`${late.name} sorts before already-applied ${lastApplied}`)
    }
  }
  return pending
}

export interface RunOptions {
  url: string
  dir?: string
  log?: (message: string) => void
}

export const runMigrations = async (options: RunOptions): Promise<string[]> => {
  const { url, dir = MIGRATIONS_DIR, log = () => {} } = options
  assertDirectUrl(url)

  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    const who = await client.query<{ current_user: string }>('select current_user')
    assertNotRuntimeRole(who.rows[0]!.current_user)

    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_KEY])
    try {
      await client.query(BOOKKEEPING_SQL)
      const rows = await client.query<{ name: string; checksum: string }>(
        'select name, checksum from schema_migrations',
      )
      const applied = new Map(rows.rows.map((row) => [row.name, row.checksum]))
      const pending = planMigrations(await loadMigrations(dir), applied)

      for (const migration of pending) {
        log(`applying ${migration.name}`)
        await applyOne(client, migration)
      }
      return pending.map((migration) => migration.name)
    } finally {
      await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
    }
  } finally {
    await client.end()
  }
}

const RECORD_SQL = 'insert into schema_migrations (name, checksum) values ($1, $2)'

const applyOne = async (client: pg.Client, migration: MigrationFile): Promise<void> => {
  try {
    if (!migration.transactional) {
      // Runs outside a transaction (e.g. CREATE INDEX CONCURRENTLY). If the
      // statements succeed and the record insert fails, the database needs a manual fix.
      await client.query(migration.sql)
      await client.query(RECORD_SQL, [migration.name, migration.checksum])
      return
    }
    await client.query('begin')
    try {
      await client.query(migration.sql)
      await client.query(RECORD_SQL, [migration.name, migration.checksum])
      await client.query('commit')
    } catch (error) {
      await client.query('rollback')
      throw error
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new MigrationError(`${migration.name} failed: ${reason}`)
  }
}

const main = async (): Promise<void> => {
  const url = process.env.DATABASE_URL_UNPOOLED
  if (!url) throw new MigrationError('DATABASE_URL_UNPOOLED is not set')
  const applied = await runMigrations({ url, log: (line) => console.log(line) })
  console.log(applied.length === 0 ? 'no pending migrations' : `applied ${applied.length}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
