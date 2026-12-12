import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test'
import {
  assertDirectUrl,
  assertNotRuntimeRole,
  loadMigrations,
  MigrationError,
  migrateFromEnv,
  planMigrations,
  runMigrations,
  sha256,
  type MigrationFile,
} from '@/db/migrate.ts'

const file = (name: string, sql: string): MigrationFile => ({
  name,
  sql,
  checksum: sha256(sql),
  transactional: true,
})

describe('assertDirectUrl', () => {
  it('rejects a pooled host', () => {
    expect(() =>
      assertDirectUrl('postgres://u:p@ep-cool-1-pooler.eu-central-1.aws.neon.tech/db'),
    ).toThrow(MigrationError)
  })

  it('accepts a direct host', () => {
    expect(() =>
      assertDirectUrl('postgres://u:p@ep-cool-1.eu-central-1.aws.neon.tech/db'),
    ).not.toThrow()
  })
})

describe('assertNotRuntimeRole', () => {
  it.each(['app', 'sweeper'])('refuses the runtime role %s', (role) => {
    expect(() => assertNotRuntimeRole(role)).toThrow(MigrationError)
  })

  it('allows the owner role', () => {
    expect(() => assertNotRuntimeRole('neondb_owner')).not.toThrow()
  })
})

describe('loadMigrations', () => {
  let dir: string

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'migrate-unit-'))
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('rejects a file that does not match NNNN_description.sql', async () => {
    const bad = await mkdtemp(path.join(dir, 'bad-'))
    await writeFile(path.join(bad, 'init.sql'), 'select 1')
    await expect(loadMigrations(bad)).rejects.toThrow(MigrationError)
  })

  it('sorts by filename and marks no-transaction files', async () => {
    const ordered = await mkdtemp(path.join(dir, 'ordered-'))
    await writeFile(path.join(ordered, '0002_b.sql'), 'select 2')
    await writeFile(path.join(ordered, '0001_a.sql'), 'select 1')
    await writeFile(
      path.join(ordered, '0003_c.sql'),
      '-- migrate: no-transaction\ncreate index concurrently x on y (z)',
    )
    const loaded = await loadMigrations(ordered)
    expect(loaded.map((m) => m.name)).toEqual(['0001_a.sql', '0002_b.sql', '0003_c.sql'])
    expect(loaded.map((m) => m.transactional)).toEqual([true, true, false])
  })
})

describe('planMigrations', () => {
  const a = file('0001_a.sql', 'select 1')
  const b = file('0002_b.sql', 'select 2')

  it('returns every file when nothing is applied', () => {
    expect(planMigrations([a, b], new Map())).toEqual([a, b])
  })

  it('returns only the files not yet applied', () => {
    expect(planMigrations([a, b], new Map([[a.name, a.checksum]]))).toEqual([b])
  })

  it('refuses an applied file whose contents changed', () => {
    const edited = file('0001_a.sql', 'select 99')
    expect(() => planMigrations([edited, b], new Map([[a.name, a.checksum]]))).toThrow(
      /edited after it was applied/,
    )
  })

  it('refuses an applied file that is no longer on disk', () => {
    expect(() => planMigrations([b], new Map([[a.name, a.checksum]]))).toThrow(
      /missing from migrations/,
    )
  })

  it('refuses a new file that sorts before an applied one', () => {
    const early = file('0000_early.sql', 'select 0')
    expect(() => planMigrations([early, b], new Map([[b.name, b.checksum]]))).toThrow(
      /sorts before already-applied/,
    )
  })
})

// Integration tests need a Postgres superuser URL (TEST_DATABASE_URL, localhost
// only). Each suite creates its own scratch database, so it never touches the
// database where the real migrations are applied.
const adminUrl = process.env.TEST_DATABASE_URL
const isLocal =
  adminUrl !== undefined && ['localhost', '127.0.0.1'].includes(new URL(adminUrl).hostname)

describe.skipIf(!isLocal)('runMigrations against Postgres', () => {
  const scratchName = `migrate_test_${Math.random().toString(36).slice(2, 10)}`
  // Built in beforeAll, not here: this describe body also runs when the suite is skipped.
  let scratchUrl = ''

  let dir: string
  let client: pg.Client

  beforeAll(async () => {
    const scratch = new URL(adminUrl!)
    scratch.pathname = `/${scratchName}`
    scratchUrl = scratch.toString()

    const admin = new pg.Client({ connectionString: adminUrl })
    await admin.connect()
    await admin.query(`create database ${scratchName}`)
    await admin.end()

    dir = await mkdtemp(path.join(os.tmpdir(), 'migrate-int-'))
    client = new pg.Client({ connectionString: scratchUrl })
    await client.connect()
  })

  afterAll(async () => {
    await client.end()
    await rm(dir, { recursive: true, force: true })
    const admin = new pg.Client({ connectionString: adminUrl })
    await admin.connect()
    await admin.query(`drop database if exists ${scratchName} with (force)`)
    await admin.end()
  })

  beforeEach(async () => {
    await client.query('drop table if exists schema_migrations, t_mig_one, t_mig_two')
    for (const entry of await readdir(dir)) await rm(path.join(dir, entry))
  })

  const run = () => runMigrations({ url: scratchUrl, dir })

  const tableExists = async (name: string) => {
    const { rows } = await client.query<{ exists: boolean }>(
      'select to_regclass($1) is not null as exists',
      [name],
    )
    return rows[0]!.exists
  }

  it('applies every file, then does nothing on a second run', async () => {
    await writeFile(path.join(dir, '0001_one.sql'), 'create table t_mig_one (id int)')
    await writeFile(path.join(dir, '0002_two.sql'), 'create table t_mig_two (id int)')

    expect(await run()).toEqual(['0001_one.sql', '0002_two.sql'])
    expect(await run()).toEqual([])
    expect(await tableExists('t_mig_two')).toBe(true)
  })

  it('rolls back a failing migration and records nothing for it', async () => {
    await writeFile(path.join(dir, '0001_one.sql'), 'create table t_mig_one (id int)')
    await writeFile(
      path.join(dir, '0002_two.sql'),
      'create table t_mig_two (id int); select * from no_such_table',
    )

    await expect(run()).rejects.toThrow(/0002_two.sql failed/)
    expect(await tableExists('t_mig_one')).toBe(true)
    expect(await tableExists('t_mig_two')).toBe(false)

    const { rows } = await client.query<{ name: string }>('select name from schema_migrations')
    expect(rows.map((row) => row.name)).toEqual(['0001_one.sql'])
  })

  it('refuses to run when an applied file was edited', async () => {
    await writeFile(path.join(dir, '0001_one.sql'), 'create table t_mig_one (id int)')
    await run()
    await writeFile(path.join(dir, '0001_one.sql'), 'create table t_mig_one (id bigint)')

    await expect(run()).rejects.toThrow(/edited after it was applied/)
  })

  it('applies a no-transaction migration outside a transaction', async () => {
    await writeFile(path.join(dir, '0001_one.sql'), 'create table t_mig_one (id int)')
    await writeFile(
      path.join(dir, '0002_index.sql'),
      '-- migrate: no-transaction\ncreate index concurrently t_mig_one_id on t_mig_one (id)',
    )

    expect(await run()).toEqual(['0001_one.sql', '0002_index.sql'])
  })

  it('leaves schema_migrations with RLS enabled and forced', async () => {
    await writeFile(path.join(dir, '0001_one.sql'), 'create table t_mig_one (id int)')
    await run()

    const { rows } = await client.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      "select relrowsecurity, relforcerowsecurity from pg_class where relname = 'schema_migrations'",
    )
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true })
  })
})

describe('migrateFromEnv', () => {
  it('refuses to run without DATABASE_URL_UNPOOLED', async () => {
    await expect(migrateFromEnv({}, () => {})).rejects.toThrow(
      new MigrationError('DATABASE_URL_UNPOOLED is not set'),
    )
  })
})

describe.skipIf(!isLocal)('migrateFromEnv against Postgres', () => {
  const scratchName = `migrate_env_${Math.random().toString(36).slice(2, 10)}`
  let scratchUrl = ''

  beforeAll(async () => {
    const scratch = new URL(adminUrl!)
    scratch.pathname = `/${scratchName}`
    scratchUrl = scratch.toString()
    const admin = new pg.Client({ connectionString: adminUrl })
    await admin.connect()
    await admin.query(`create database ${scratchName}`)
    await admin.end()
  })

  afterAll(async () => {
    const admin = new pg.Client({ connectionString: adminUrl })
    await admin.connect()
    await admin.query(`drop database if exists ${scratchName} with (force)`)
    await admin.end()
  })

  it('applies the real migrations, then reports nothing pending', async () => {
    const lines: string[] = []
    const env = { DATABASE_URL_UNPOOLED: scratchUrl }

    const applied = await migrateFromEnv(env, (line) => lines.push(line))
    expect(applied.length).toBeGreaterThan(0)
    expect(lines.at(-1)).toBe(`applied ${applied.length}`)

    await expect(migrateFromEnv(env, (line) => lines.push(line))).resolves.toEqual([])
    expect(lines.at(-1)).toBe('no pending migrations')
  })
})
