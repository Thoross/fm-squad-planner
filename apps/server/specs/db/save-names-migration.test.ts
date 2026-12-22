import { randomUUID } from 'node:crypto'
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { afterAll, beforeAll, expect, it, describe } from 'vite-plus/test'
import { MIGRATIONS_DIR, runMigrations } from '@/db/migrate.ts'

// Migration 0014 over a database that already holds saves: the backfills, and
// that they move no save's version. It runs in its own scratch database, since
// the shared one is migrated before any spec starts.
const adminUrl = process.env.TEST_DATABASE_URL
const isLocal =
  adminUrl !== undefined && ['localhost', '127.0.0.1'].includes(new URL(adminUrl).hostname)
const MIGRATION = '0014_save_names.sql'

describe.skipIf(!isLocal)('migration 0014, over existing saves', () => {
  const scratchName = `save_names_${Math.random().toString(36).slice(2, 10)}`
  const userId = randomUUID()
  const saveId = randomUUID()
  const clubId = randomUUID()
  let dir: string
  let admin: pg.Client
  let client: pg.Client

  const insertSave = (id: string) =>
    client.query(
      `insert into saves (id, user_id, manager_name, save_type, game_label)
       values ($1, $2, 'Sam Okafor', 'single_club', 'FM26')`,
      [id, userId],
    )

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl })
    await admin.connect()
    await admin.query(`create database ${scratchName}`)
    const scratch = new URL(adminUrl!)
    scratch.pathname = `/${scratchName}`
    const url = scratch.toString()
    client = new pg.Client({ connectionString: url })
    await client.connect()

    dir = await mkdtemp(path.join(os.tmpdir(), 'save-names-'))
    const names = (await readdir(MIGRATIONS_DIR)).filter((n) => n.endsWith('.sql')).sort()
    const copy = (name: string) => copyFile(path.join(MIGRATIONS_DIR, name), path.join(dir, name))
    for (const name of names.filter((n) => n < MIGRATION)) await copy(name)
    await runMigrations({ url, dir })

    await client.query('insert into users (id, subject) values ($1, $2)', [userId, userId])
    await insertSave(saveId)
    await client.query(
      `insert into clubs (id, save_id, user_id, name, tenure_start)
       values ($1, $2, $3, 'Norwich', '2025-07-01')`,
      [clubId, saveId, userId],
    )
    await client.query(
      `insert into formations (id, club_id, user_id, name) values ($1, $2, $3, '4-4-2')`,
      [randomUUID(), clubId, userId],
    )
    await client.query(
      'insert into save_revisions (save_id, user_id, revision) values ($1, $2, 7)',
      [saveId, userId],
    )
    // Each row last written at a known time, the formation most recently.
    for (const [table, day] of [
      ['saves', '2026-01-01'],
      ['clubs', '2026-01-02'],
      ['formations', '2026-01-03'],
    ]) {
      await client.query(`alter table ${table} disable trigger set_row_version`)
      await client.query(`update ${table} set updated_at = $1`, [`${day}T00:00:00Z`])
      await client.query(`alter table ${table} enable trigger set_row_version`)
    }

    await copy(MIGRATION)
    expect(await runMigrations({ url, dir })).toEqual([MIGRATION])
  })

  afterAll(async () => {
    await client.end()
    await admin.query(`drop database if exists ${scratchName} with (force)`)
    await admin.end()
    await rm(dir, { recursive: true, force: true })
  })

  it("names each save after its manager, leaving the row's version and time alone", async () => {
    const { rows } = await client.query(
      'select name, version, updated_at from saves where id = $1',
      [saveId],
    )
    expect(rows).toEqual([
      { name: 'Sam Okafor', version: '1', updated_at: new Date('2026-01-01T00:00:00Z') },
    ])
  })

  it('takes the edit time from the newest row of the save, and keeps the revision', async () => {
    const { rows } = await client.query(
      'select revision, edited_at from save_revisions where save_id = $1',
      [saveId],
    )
    expect(rows).toEqual([{ revision: '7', edited_at: new Date('2026-01-03T00:00:00Z') }])
  })

  it('leaves the version trigger on', async () => {
    const { rows } = await client.query(
      "update saves set name = 'Road to Europe' where id = $1 returning version",
      [saveId],
    )
    expect(rows).toEqual([{ version: '2' }])
  })

  it('names a save that an API revision without the column inserts', async () => {
    const id = randomUUID()
    await insertSave(id)
    const { rows } = await client.query('select name from saves where id = $1', [id])
    expect(rows).toEqual([{ name: 'Sam Okafor' }])
  })

  it('refuses a blank name', async () => {
    await expect(
      client.query("update saves set name = '  ' where id = $1", [saveId]),
    ).rejects.toMatchObject({ code: '23514' })
  })
})
