// A save document's mapping onto the tables: which table holds each
// collection, in what order a whole document is inserted, and how it is read
// back as one LoadedSave.
//
// The shared package's entities carry no user_id, and the squad tables hold a
// club_id the entity does not (ADR 0002 pins every row to its club). Both are
// added on the way in and stripped on the way out by the package's own schemas.

import {
  ENTITY_SCHEMAS,
  loadedSaveSchema,
  type BatchEntity,
  type EntityName,
  type LoadedSave,
  type SaveBundle,
  type StaleRow,
  type WrittenVersion,
} from '@thoross/fm-squad-planner-shared'
import type { Tx } from '../../db/client.js'

type Collection = Exclude<keyof SaveBundle, 'save'>
type Row = Record<string, unknown> & { id?: string }

// Each row's club, for the tables that pin one the entity does not carry.
// Group B has already refused a row whose parent is missing, so every lookup
// finds one.
type ClubById = Map<string, string | undefined>
interface ClubLookup {
  byPlayer: ClubById
  byFormation: ClubById
  byFormationPosition: ClubById
  bySeason: ClubById
  byPlan: ClubById
}

// One table's part in the document. The differences between the save, the
// collections and player_positions are settled here, once, by the builders
// below, so the insert, the stale check and the load never branch on them.
interface TableSpec {
  entity: EntityName
  table: string
  key: keyof SaveBundle
  // The document's rows for this table.
  rowsIn: (doc: SaveBundle) => Row[]
  // The row as inserted: the user, and the club where the entity lacks it.
  stamp: (row: Row, userId: string, clubs: ClubLookup) => Row
  columns: string
  // What the insert returns: id and version, or nothing for player_positions,
  // which has neither (it is set membership).
  returning: string
  versioned: boolean
  // The table's value in the loaded document, for the save $1.
  load: string
}

// set_row_version() owns version and updated_at, and created_at is the
// column default: none of the three is taken from the client.
const SET_BY_SERVER = new Set(['version', 'created_at', 'updated_at'])

const clientFields = (entity: EntityName): string[] =>
  Object.keys(ENTITY_SCHEMAS[entity].shape).filter((f) => !SET_BY_SERVER.has(f))

const saveTable = (): TableSpec => ({
  entity: 'save',
  table: 'saves',
  key: 'save',
  rowsIn: (doc) => [doc.save as Row],
  stamp: (row, userId) => ({ ...row, user_id: userId }),
  columns: [...clientFields('save'), 'user_id'].join(', '),
  returning: 'returning id, version',
  versioned: true,
  load: '(select to_jsonb(t) from saves t where t.id = $1)',
})

interface CollectionDef {
  entity: EntityName
  table: string
  key: Collection
  clubOf?: (row: Row, clubs: ClubLookup) => string | undefined
  unversioned?: true
  where?: string
  orderBy?: string
}

// A field the validated document holds as a uuid, read without a check.
const asId = (value: unknown) => value as string

// Every collection but clubs hangs off a club of the save.
const UNDER_SAVE = 't.club_id in (select c.id from clubs c where c.save_id = $1)'

const collectionTable = ({
  entity,
  table,
  key,
  clubOf,
  unversioned,
  where = UNDER_SAVE,
  orderBy = 't.id',
}: CollectionDef): TableSpec => ({
  entity,
  table,
  key,
  rowsIn: (doc) => doc[key] as Row[],
  stamp: clubOf
    ? (row, userId, clubs) => ({ ...row, user_id: userId, club_id: clubOf(row, clubs) })
    : (row, userId) => ({ ...row, user_id: userId }),
  columns: [...clientFields(entity), 'user_id', ...(clubOf ? ['club_id'] : [])].join(', '),
  returning: unversioned ? '' : 'returning id, version',
  versioned: !unversioned,
  load: `coalesce((select jsonb_agg(to_jsonb(t) order by ${orderBy})
          from ${table} t where ${where}), '[]'::jsonb)`,
})

// Parents first, so every immediate FK is met as each table is written. The
// three pointers back into children are deferred instead (migration 0006).
const TABLES: readonly TableSpec[] = [
  saveTable(),
  collectionTable({ entity: 'club', table: 'clubs', key: 'clubs', where: 't.save_id = $1' }),
  collectionTable({ entity: 'season', table: 'seasons', key: 'seasons' }),
  collectionTable({ entity: 'player', table: 'players', key: 'players' }),
  collectionTable({
    entity: 'player_position',
    table: 'player_positions',
    key: 'player_positions',
    clubOf: (row, clubs) => clubs.byPlayer.get(asId(row.player_id)),
    unversioned: true,
    orderBy: 't.player_id, t.slot_code',
  }),
  collectionTable({ entity: 'formation', table: 'formations', key: 'formations' }),
  collectionTable({
    entity: 'formation_position',
    table: 'formation_positions',
    key: 'formation_positions',
    clubOf: (row, clubs) => clubs.byFormation.get(asId(row.formation_id)),
  }),
  collectionTable({
    entity: 'depth_slot',
    table: 'depth_slots',
    key: 'depth_slots',
    clubOf: (row, clubs) => clubs.byFormationPosition.get(asId(row.formation_position_id)),
  }),
  collectionTable({
    entity: 'transfer_plan',
    table: 'transfer_plans',
    key: 'transfer_plans',
    clubOf: (row, clubs) => clubs.bySeason.get(asId(row.season_id)),
  }),
  collectionTable({
    entity: 'transfer_plan_sale',
    table: 'transfer_plan_sales',
    key: 'transfer_plan_sales',
    clubOf: (row, clubs) => clubs.byPlan.get(asId(row.plan_id)),
  }),
  collectionTable({
    entity: 'transfer_plan_target',
    table: 'transfer_plan_targets',
    key: 'transfer_plan_targets',
    clubOf: (row, clubs) => clubs.byPlan.get(asId(row.plan_id)),
  }),
]

// Every table but player_positions: the rows with an id and a version.
const VERSIONED = TABLES.filter((t) => t.versioned) as readonly (TableSpec & {
  entity: BatchEntity
})[]

const clubLookup = (doc: SaveBundle): ClubLookup => {
  const byFormation: ClubById = new Map(doc.formations.map((r) => [r.id, r.club_id]))
  const bySeason: ClubById = new Map(doc.seasons.map((r) => [r.id, r.club_id]))
  return {
    byPlayer: new Map(doc.players.map((r) => [r.id, r.club_id])),
    byFormation,
    byFormationPosition: new Map(
      doc.formation_positions.map((r) => [r.id, byFormation.get(r.formation_id)]),
    ),
    bySeason,
    byPlan: new Map(doc.transfer_plans.map((r) => [r.id, bySeason.get(r.season_id)])),
  }
}

// Inserts a whole, validated document for the user, parent-first, and returns
// each versioned row's version as the database set it. The caller has deferred
// the pointer constraints, so the save and its clubs land with their pointers
// already set, at version 1.
export const insertDocument = async (
  tx: Tx,
  userId: string,
  doc: SaveBundle,
): Promise<WrittenVersion[]> => {
  const clubs = clubLookup(doc)
  const versions: WrittenVersion[] = []
  for (const spec of TABLES) {
    const rows = spec.rowsIn(doc)
    if (rows.length === 0) continue
    const payload = rows.map((row) => spec.stamp(row, userId, clubs))
    const { rows: written } = await tx.query<{ id: string; version: string }>(
      `insert into ${spec.table} (${spec.columns})
       select ${spec.columns} from jsonb_populate_recordset(null::${spec.table}, $1::jsonb)
       ${spec.returning}`,
      [JSON.stringify(payload)],
    )
    for (const { id, version } of written) {
      versions.push({ entity: spec.entity as BatchEntity, id, version: Number(version) })
    }
  }
  return versions
}

// The caller's own rows among the document's ids, each tagged stale with its
// current row: a create that meets an existing row (ADR 0006's table). Row-
// level security hides every other user's rows, so those are not found here.
export const ownExistingRows = async (tx: Tx, doc: SaveBundle): Promise<StaleRow[]> => {
  const stale: StaleRow[] = []
  for (const spec of VERSIONED) {
    const ids = spec.rowsIn(doc).map((row) => asId(row.id))
    if (ids.length === 0) continue
    const { rows } = await tx.query<{ id: string; row: unknown }>(
      `select t.id, to_jsonb(t) as row from ${spec.table} t where t.id = any($1::uuid[]) order by t.id`,
      [ids],
    )
    for (const { id, row } of rows) {
      const current = ENTITY_SCHEMAS[spec.entity].parse(row)
      stale.push({ reason: 'stale', entity: spec.entity, id, current } as StaleRow)
    }
  }
  return stale
}

// The rows of every collection under one save, as a single query. Each
// collection is ordered by its key, since the client's order is not stored.
const LOAD_QUERY = `select jsonb_build_object(
  ${TABLES.map((spec) => `'${spec.key}', ${spec.load}`).join(',\n  ')}
) as document`

// The whole save as one LoadedSave. The caller has checked the save exists
// (its revision row) in the same transaction. The package's schema strips the
// columns the domain record does not carry.
export const loadDocument = async (
  tx: Tx,
  saveId: string,
  revision: number,
): Promise<LoadedSave> => {
  const { rows } = await tx.query<{ document: unknown }>(LOAD_QUERY, [saveId])
  return loadedSaveSchema.parse({ revision, document: rows[0]!.document })
}
