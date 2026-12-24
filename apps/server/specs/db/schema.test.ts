import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import {
  clubSchema,
  depthSlotSchema,
  formationPositionSchema,
  formationSchema,
  playerFieldsSchema,
  playerPositionSchema,
  saveSchema,
  seasonSchema,
  transferPlanSaleSchema,
  transferPlanSchema,
  transferPlanTargetSchema,
  VOCABULARIES,
  VOCABULARY_COLUMN_ALIASES,
} from '@thoross/fm-squad-planner-shared'
import {
  CATALOGUE_SOURCE,
  NATIONS,
  NATION_COUNT,
  PLAYING_TIME_CATALOGUE,
  POSITION_GROUPS,
  SLOT_CODES,
  positionGroupOf,
} from '@thoross/fm-squad-planner-shared/catalogue'
import { isForeignKeyViolation } from '@/db/errors.ts'
import { failure } from '../fixtures/failure.ts'
import { createUser, deleteUsers, seedSaveGraph, type SaveGraph } from '../fixtures/saveGraph.ts'

// Schema integrity for migrations 0003 and 0004 (server v1 ticket 05). These
// run as the owner role: RLS does not apply, so what refuses a write here is
// the schema itself. TEST_DATABASE_URL is the migrated database.
const url = process.env.TEST_DATABASE_URL

const VERSIONED_TABLES = [
  'clubs',
  'depth_slots',
  'formation_positions',
  'formations',
  'players',
  'saves',
  'seasons',
  'transfer_plan_sales',
  'transfer_plan_targets',
  'transfer_plans',
]

describe.skipIf(!url)('the save schema', () => {
  let client: pg.Client
  const users: string[] = []

  const rowsOf = async <R extends pg.QueryResultRow>(sql: string, params?: unknown[]) =>
    (await client.query<R>(sql, params)).rows

  const queryFailure = (sql: string, params?: unknown[]) => failure(client.query(sql, params))

  const newUser = async () => {
    const id = await createUser(client)
    users.push(id)
    return id
  }

  // A second club in the same save, with its own season, player and formation.
  const addClub = async (g: SaveGraph) => {
    const c = {
      clubId: randomUUID(),
      seasonId: randomUUID(),
      playerId: randomUUID(),
      formationId: randomUUID(),
    }
    await client.query(
      `insert into clubs (id, save_id, user_id, name, tenure_start)
       values ($1, $2, $3, 'Second', '2026-07-01')`,
      [c.clubId, g.saveId, g.userId],
    )
    await client.query(
      `insert into seasons (id, club_id, user_id, label, start_date, end_date)
       values ($1, $2, $3, '2025/26', '2025-07-01', '2026-06-30')`,
      [c.seasonId, c.clubId, g.userId],
    )
    await client.query(
      `insert into players (id, club_id, user_id, name, current_ability_stars,
         current_ability_scale, potential_floor, potential_ceiling)
       values ($1, $2, $3, 'Other', 2, 'youth', 2, 3)`,
      [c.playerId, c.clubId, g.userId],
    )
    await client.query(
      `insert into formations (id, club_id, user_id, name) values ($1, $2, $3, '4-3-3')`,
      [c.formationId, c.clubId, g.userId],
    )
    return c
  }

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url })
    await client.connect()
  })

  afterAll(async () => {
    await deleteUsers(client, users)
    await client.end()
  })

  describe('client-generated primary keys', () => {
    it('have no default on any table but the identity mirror', async () => {
      const rows = await rowsOf(`
        select c.relname, a.attname
        from pg_index i
          join pg_class c on c.oid = i.indrelid
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
        where i.indisprimary and n.nspname = 'public' and a.atttypid = 'uuid'::regtype
          and a.atthasdef and c.relname <> 'users'`)
      expect(rows).toEqual([])
    })

    it('refuse an insert that omits the id', async () => {
      const userId = await newUser()
      const error = await queryFailure(
        `insert into saves (user_id, name, manager_name, save_type, game_label)
         values ($1, 'S', 'M', 'single_club', 'FM26')`,
        [userId],
      )
      expect(error).toMatchObject({ code: '23502', column: 'id' })
    })
  })

  it('refuses a save inserted without a name', async () => {
    const userId = await newUser()
    const error = await queryFailure(
      `insert into saves (id, user_id, manager_name, save_type, game_label)
       values ($1, $2, 'M', 'single_club', 'FM26')`,
      [randomUUID(), userId],
    )
    expect(error).toMatchObject({ code: '23502', column: 'name' })
  })

  describe('set_row_version()', () => {
    it('fires before insert and update on every table that carries version', async () => {
      const rows = await rowsOf<{ relname: string }>(`
        select c.relname
        from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where t.tgname = 'set_row_version' and not t.tgisinternal
          and t.tgfoid = 'public.set_row_version'::regproc
          -- before (2), row (1), insert (4), update (16)
          and t.tgtype & (1 | 2 | 4 | 16) = (1 | 2 | 4 | 16)
        order by c.relname`)
      const versioned = await rowsOf<{ relname: string }>(`
        select c.relname
        from pg_attribute a
          join pg_class c on c.oid = a.attrelid
          join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and a.attname = 'version'
        order by c.relname`)
      expect(rows.map((row) => row.relname)).toEqual(VERSIONED_TABLES)
      expect(versioned.map((row) => row.relname)).toEqual(VERSIONED_TABLES)
    })

    it('overwrites a client-supplied version and updated_at on insert', async () => {
      const userId = await newUser()
      const [row] = await rowsOf<{ version: string; stale: boolean }>(
        `insert into saves (id, user_id, name, manager_name, save_type, game_label, version, updated_at)
         values ($1, $2, 'S', 'M', 'single_club', 'FM26', 99, '2000-01-01')
         returning version, updated_at < now() - interval '1 day' as stale`,
        [randomUUID(), userId],
      )
      expect(row).toEqual({ version: '1', stale: false })
    })

    it.each(VERSIONED_TABLES)(
      'overwrites a client-supplied version and updated_at on update of %s',
      async (table) => {
        const g = await seedSaveGraph(client, await newUser())
        const name = pg.escapeIdentifier(table)
        const [before] = await rowsOf<{ version: string }>(
          `select version from ${name} where user_id = $1`,
          [g.userId],
        )
        const sql = `update ${name}
          set version = 99, updated_at = '2000-01-01' where user_id = $1
          returning version::int, updated_at < now() - interval '1 day' as stale`
        const start = Number(before!.version)
        expect(await rowsOf(sql, [g.userId])).toEqual([{ version: start + 1, stale: false }])
        expect(await rowsOf(sql, [g.userId])).toEqual([{ version: start + 2, stale: false }])
      },
    )
  })

  describe('composite foreign keys refuse cross-owner references', () => {
    let a: SaveGraph
    let b: SaveGraph

    beforeAll(async () => {
      a = await seedSaveGraph(client, await newUser())
      b = await seedSaveGraph(client, await newUser())
    })

    it.each([
      [
        "a club of A's under B's save",
        `insert into clubs (id, save_id, user_id, name, tenure_start)
         values (gen_random_uuid(), $1, $2, 'X', '2025-07-01')`,
        () => [b.saveId, a.userId],
      ],
      [
        "a player of A's in B's club",
        `insert into players (id, club_id, user_id, name, current_ability_stars,
           current_ability_scale, potential_floor, potential_ceiling)
         values (gen_random_uuid(), $1, $2, 'X', 1, 'first_team', 1, 1)`,
        () => [b.clubId, a.userId],
      ],
      [
        "A's active save pointing at B's save",
        `update active_saves set save_id = $1 where user_id = $2`,
        () => [b.saveId, a.userId],
      ],
    ])('refuses %s', async (_label, sql, params) => {
      const error = await queryFailure(sql, params())
      expect(isForeignKeyViolation(error), String(error)).toBe(true)
    })

    it("refuses A's revision row for B's save, once B's own row is gone", async () => {
      await client.query('delete from save_revisions where save_id = $1', [b.saveId])
      const error = await queryFailure(
        'insert into save_revisions (save_id, user_id) values ($1, $2)',
        [b.saveId, a.userId],
      )
      expect(isForeignKeyViolation(error), String(error)).toBe(true)
    })

    it("refuses A's save pointing its active club at B's club", async () => {
      const error = await queryFailure('update saves set active_club_id = $1 where id = $2', [
        b.clubId,
        a.saveId,
      ])
      expect(isForeignKeyViolation(error), String(error)).toBe(true)
    })
  })

  describe('composite foreign keys refuse cross-club references within one save', () => {
    let g: SaveGraph
    let other: Awaited<ReturnType<typeof addClub>>

    beforeAll(async () => {
      g = await seedSaveGraph(client, await newUser())
      other = await addClub(g)
    })

    it.each([
      [
        "a depth slot holding another club's player",
        `insert into depth_slots (id, formation_position_id, player_id, club_id, user_id, rank)
         values (gen_random_uuid(), $1, $2, $3, $4, 2)`,
        () => [g.formationPositionId, other.playerId, g.clubId, g.userId],
      ],
      [
        "a sale of another club's player",
        `insert into transfer_plan_sales (id, plan_id, player_id, club_id, user_id)
         values (gen_random_uuid(), $1, $2, $3, $4)`,
        () => [g.planId, other.playerId, g.clubId, g.userId],
      ],
      [
        "a target signed as another club's player",
        `update transfer_plan_targets set signed_at = '2026-01-01', signed_player_id = $1
         where id = $2`,
        () => [other.playerId, g.targetId],
      ],
      [
        "a plan for another club's season",
        `update transfer_plans set season_id = $1 where id = $2`,
        () => [other.seasonId, g.planId],
      ],
      [
        'an active season from another club',
        `update clubs set active_season_id = $1 where id = $2`,
        () => [other.seasonId, g.clubId],
      ],
      [
        'an active formation from another club',
        `update clubs set active_formation_id = $1 where id = $2`,
        () => [other.formationId, g.clubId],
      ],
    ])('refuses %s', async (_label, sql, params) => {
      const error = await queryFailure(sql, params())
      expect(isForeignKeyViolation(error), String(error)).toBe(true)
    })

    it('refuses a save whose active club belongs to another save', async () => {
      const saveId = randomUUID()
      await client.query(
        `insert into saves (id, user_id, name, manager_name, save_type, game_label)
         values ($1, $2, 'S', 'M', 'journeyman', 'FM27')`,
        [saveId, g.userId],
      )
      const error = await queryFailure('update saves set active_club_id = $1 where id = $2', [
        g.clubId,
        saveId,
      ])
      expect(isForeignKeyViolation(error), String(error)).toBe(true)
    })

    it('refuses a role that is not valid for the position', async () => {
      // A goalkeeper's role on the fixture's centre-back position.
      const goalkeeperOnly = CATALOGUE_SOURCE.inPossessionRoles['Goalkeeper']!.find(
        (name) => !CATALOGUE_SOURCE.inPossessionRoles['Centre-Back']!.includes(name),
      )
      expect(goalkeeperOnly).toBeDefined()
      const error = await queryFailure(
        'update formation_positions set in_possession_role = $1 where id = $2',
        [goalkeeperOnly, g.formationPositionId],
      )
      expect(isForeignKeyViolation(error), String(error)).toBe(true)
    })
  })

  describe('the season exclusion constraint', () => {
    let g: SaveGraph

    beforeAll(async () => {
      g = await seedSaveGraph(client, await newUser())
    })

    const addSeason = (clubId: string, start: string, end: string) =>
      queryFailure(
        `insert into seasons (id, club_id, user_id, label, start_date, end_date)
         values (gen_random_uuid(), $1, $2, 'S', $3, $4)`,
        [clubId, g.userId, start, end],
      )

    it('refuses an overlapping season within one club', async () => {
      expect(await addSeason(g.clubId, '2026-01-01', '2026-12-31')).toMatchObject({
        code: '23P01',
        constraint: 'seasons_no_overlap',
      })
    })

    it('treats both end dates as inclusive', async () => {
      expect(await addSeason(g.clubId, '2026-06-30', '2027-06-30')).toMatchObject({
        code: '23P01',
      })
      expect(await addSeason(g.clubId, '2026-07-01', '2027-06-30')).toBeUndefined()
    })

    it('allows overlapping seasons at different clubs', async () => {
      const other = await addClub(g)
      expect(await addSeason(other.clubId, '2026-07-01', '2027-06-30')).toBeUndefined()
    })
  })

  describe('deletes', () => {
    it('null only the pointer column when the active club, season or formation goes', async () => {
      const g = await seedSaveGraph(client, await newUser())
      await client.query('delete from formations where id = $1', [g.formationId])
      await client.query('delete from seasons where id = $1', [g.seasonId])
      const [club] = await rowsOf(
        'select id, active_season_id, active_formation_id from clubs where id = $1',
        [g.clubId],
      )
      expect(club).toEqual({ id: g.clubId, active_season_id: null, active_formation_id: null })
      await client.query('delete from clubs where id = $1', [g.clubId])
      const [save] = await rowsOf('select id, active_club_id from saves where id = $1', [g.saveId])
      expect(save).toEqual({ id: g.saveId, active_club_id: null })
    })

    it('never reach a player from the formation side', async () => {
      const g = await seedSaveGraph(client, await newUser())
      await client.query('delete from formations where id = $1', [g.formationId])
      expect(await rowsOf('select id from depth_slots where id = $1', [g.depthSlotId])).toEqual([])
      expect(await rowsOf('select id from players where id = $1', [g.playerId])).toEqual([
        { id: g.playerId },
      ])
      const reachingPlayers = await rowsOf(`
        select c.conrelid::regclass::text as from_table
        from pg_constraint c
        where c.contype = 'f' and c.confrelid = 'public.players'::regclass
          and c.conrelid in ('public.formations'::regclass, 'public.formation_positions'::regclass)`)
      expect(reachingPlayers).toEqual([])
    })

    it('keep a signed target signed when its player is deleted', async () => {
      const g = await seedSaveGraph(client, await newUser())
      await client.query(
        `update transfer_plan_targets set signed_at = '2026-01-15', signed_player_id = $1 where id = $2`,
        [g.playerId, g.targetId],
      )
      await client.query('delete from players where id = $1', [g.playerId])
      const [target] = await rowsOf(
        `select signed_at::text, signed_player_id, club_id from transfer_plan_targets where id = $1`,
        [g.targetId],
      )
      expect(target).toEqual({ signed_at: '2026-01-15', signed_player_id: null, club_id: g.clubId })
      expect(await rowsOf('select id from transfer_plan_sales where id = $1', [g.saleId])).toEqual(
        [],
      )
    })

    it('cascade the whole graph from the user', async () => {
      const g = await seedSaveGraph(client, await createUser(client))
      await deleteUsers(client, [g.userId])
      const [left] = await rowsOf<{ n: number }>(
        `select (select count(*) from saves where user_id = $1)
              + (select count(*) from applied_batches where user_id = $1)
              + (select count(*) from active_saves where user_id = $1)
              + (select count(*) from players where user_id = $1) as n`,
        [g.userId],
      )
      expect(Number(left!.n)).toBe(0)
    })
  })

  describe('players', () => {
    it.each([
      'current_ability_stars',
      'current_ability_scale',
      'potential_floor',
      'potential_ceiling',
    ])('require %s', async (column) => {
      const g = await seedSaveGraph(client, await newUser())
      const error = await queryFailure(
        `update players set ${pg.escapeIdentifier(column)} = null where id = $1`,
        [g.playerId],
      )
      expect(error).toMatchObject({ code: '23502', column })
    })

    it('leave counts_as_foreign null when it is not given', async () => {
      const g = await seedSaveGraph(client, await newUser())
      expect(
        await rowsOf('select counts_as_foreign from players where id = $1', [g.playerId]),
      ).toEqual([{ counts_as_foreign: null }])
    })

    it('refuse a rating off the half-star grid, or a ceiling below the floor', async () => {
      const g = await seedSaveGraph(client, await newUser())
      const set = (sql: string) =>
        queryFailure(`update players set ${sql} where id = $1`, [g.playerId])
      expect(await set('current_ability_stars = 3.3')).toMatchObject({ code: '23514' })
      expect(await set('potential_ceiling = 2')).toMatchObject({ code: '23514' })
    })
  })

  describe('transfer targets', () => {
    it('allow a position with no name, and refuse neither', async () => {
      const g = await seedSaveGraph(client, await newUser())
      const insert = (name: string | null, group: string | null) =>
        queryFailure(
          `insert into transfer_plan_targets (id, plan_id, club_id, user_id, name, position_group)
           values (gen_random_uuid(), $1, $2, $3, $4, $5)`,
          [g.planId, g.clubId, g.userId, name, group],
        )
      expect(await insert(null, 'Striker')).toBeUndefined()
      expect(await insert(null, null)).toMatchObject({ code: '23514' })
      expect(await insert('  ', 'Striker')).toMatchObject({ code: '23514' })
      expect(isForeignKeyViolation(await insert(null, 'Not A Group'))).toBe(true)
    })

    it('take an expected wage as an amount and its period, both or neither (client ADR 0030)', async () => {
      const g = await seedSaveGraph(client, await newUser())
      const set = (amount: number | null, period: string | null) =>
        queryFailure(
          `update transfer_plan_targets
           set expected_wage_amount = $2, expected_wage_period = $3 where id = $1`,
          [g.targetId, amount, period],
        )
      expect(await set(3500, 'per_week')).toBeUndefined()
      expect(await set(0, 'per_annum')).toBeUndefined()
      expect(await set(null, null)).toBeUndefined()
      expect(await set(3500, null)).toMatchObject({ code: '23514' })
      expect(await set(null, 'per_week')).toMatchObject({ code: '23514' })
      expect(await set(-1, 'per_week')).toMatchObject({ code: '23514' })
      expect(await set(3500, 'per_month')).toMatchObject({ code: '23514' })
    })
  })

  describe('the catalogue seeds match the shared package', () => {
    it('position_groups', async () => {
      const rows = await rowsOf('select name, sort_order from position_groups order by sort_order')
      expect(rows).toEqual(POSITION_GROUPS.map((name, sort_order) => ({ name, sort_order })))
      expect(rows).toHaveLength(10)
    })

    it('slot_codes, with the DM/ST rename', async () => {
      const rows = await rowsOf(
        'select code, position_group, sort_order from slot_codes order by sort_order',
      )
      expect(rows).toEqual(
        SLOT_CODES.map((code, sort_order) => ({
          code,
          position_group: positionGroupOf(code),
          sort_order,
        })),
      )
      expect(rows).toHaveLength(24)
      const codes = rows.map((row) => row.code)
      expect(codes).toEqual(expect.arrayContaining(['DM', 'DML', 'DMR', 'ST', 'STL', 'STR']))
      expect(
        codes.some((code) => ['DMC', 'DMCL', 'DMCR', 'STC', 'STCL', 'STCR'].includes(code)),
      ).toBe(false)
    })

    it.each([
      ['in_possession_roles', CATALOGUE_SOURCE.inPossessionRoles, 50],
      ['out_of_possession_roles', CATALOGUE_SOURCE.outOfPossessionRoles, 37],
    ] as const)('%s', async (table, source, count) => {
      const rows = await rowsOf<{ position_group: string; name: string }>(
        `select position_group, name from ${table}`,
      )
      const pairs = (list: { position_group: string; name: string }[]) =>
        list.map((row) => `${row.position_group}/${row.name}`).sort()
      const expected = Object.entries(source).flatMap(([position_group, names]) =>
        names.map((name) => ({ position_group, name })),
      )
      expect(pairs(rows)).toEqual(pairs(expected))
      expect(rows).toHaveLength(count)
    })

    it('playing_time_categories, sort_order being the array index', async () => {
      const rows = await rowsOf(
        'select code, label, sort_order from playing_time_categories order by sort_order',
      )
      expect(rows).toEqual(
        PLAYING_TIME_CATALOGUE.map(({ code, label }, sort_order) => ({ code, label, sort_order })),
      )
      expect(rows).toHaveLength(14)
    })

    it('countries, with the home nations and no length check', async () => {
      const rows = await rowsOf<{ code: string; name: string }>(
        'select code, name from countries order by code',
      )
      const expected = NATIONS.map(({ code, name }) => ({ code, name })).sort((x, y) =>
        x.code < y.code ? -1 : 1,
      )
      expect(rows).toEqual(expected)
      expect(rows).toHaveLength(NATION_COUNT)
      expect(rows).toHaveLength(253)
      expect(rows.map((row) => row.code)).toEqual(expect.arrayContaining(['GB-ENG', 'XK']))
    })
  })

  describe('the shared package', () => {
    // Every `check (col in (...))` the database holds, as Postgres prints it:
    // CHECK ((col = ANY (ARRAY['a'::text, 'b'::text]))).
    const checkedVocabularies = async () => {
      const rows = await rowsOf<{ def: string }>(`
        select pg_get_constraintdef(k.oid) as def
        from pg_constraint k join pg_namespace n on n.oid = k.connamespace
        where n.nspname = 'public' and k.contype = 'c'`)
      const found = new Map<string, string[]>()
      for (const { def } of rows) {
        const match = /^CHECK \(\((\w+) = ANY \(ARRAY\[(.*)\]\)\)\)$/.exec(def)
        if (!match) continue
        const values = [...match[2]!.matchAll(/'([^']*)'::text/g)].map((m) => m[1]!)
        const existing = found.get(match[1]!)
        if (existing) expect(values, match[1]).toEqual(existing)
        found.set(match[1]!, values)
      }
      return found
    }

    it("checks every closed vocabulary with the package's spelling and order", async () => {
      const found = await checkedVocabularies()
      const aliases: Record<string, string> = VOCABULARY_COLUMN_ALIASES
      const asVocabularies = Object.fromEntries(
        [...found].map(([column, values]) => [aliases[column] ?? column, values]),
      )
      const expected = Object.fromEntries(
        Object.entries(VOCABULARIES).map(([name, values]) => [name, [...values]]),
      )
      expect(asVocabularies).toEqual(expected)
      expect(found.get('wage_budget_period')).toEqual([...VOCABULARIES.wage_period])
    })

    it("mirrors each entity's fields, adding only the server's ownership columns", async () => {
      const tables = {
        saves: saveSchema,
        clubs: clubSchema,
        seasons: seasonSchema,
        players: playerFieldsSchema,
        player_positions: playerPositionSchema,
        formations: formationSchema,
        formation_positions: formationPositionSchema,
        depth_slots: depthSlotSchema,
        transfer_plans: transferPlanSchema,
        transfer_plan_sales: transferPlanSaleSchema,
        transfer_plan_targets: transferPlanTargetSchema,
      }
      for (const [table, schema] of Object.entries(tables)) {
        const fields = Object.keys(schema.shape)
        const columns = (
          await rowsOf<{ attname: string }>(
            `select attname from pg_attribute
             where attrelid = $1::regclass and attnum > 0 and not attisdropped`,
            [`public.${table}`],
          )
        ).map((row) => row.attname)
        const serverOnly = columns.filter((column) => !fields.includes(column)).sort()
        expect(
          fields.filter((field) => !columns.includes(field)),
          table,
        ).toEqual([])
        expect(
          serverOnly.every((column) => column === 'user_id' || column === 'club_id'),
          `${table} has server-only columns ${serverOnly.join(', ')}`,
        ).toBe(true)
      }
    })
  })
})
