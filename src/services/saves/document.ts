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
type ClubOf = Map<string, string | undefined>
interface ClubIndex {
  ofPlayer: ClubOf
  ofFormation: ClubOf
  ofFormationPosition: ClubOf
  ofSeason: ClubOf
  ofPlan: ClubOf
}

interface TableSpec {
  entity: EntityName
  table: string
  key: keyof SaveBundle
  // The club_id column's value for a row, where the entity lacks it.
  clubOf?: (row: Row, index: ClubIndex) => string | undefined
  // player_positions alone has no id and no version: it is set membership.
  versioned: boolean
  // How a load finds the table's rows under save $1, and orders them.
  loadWhere: string
  loadOrder: string
}

// A field the validated document holds as a uuid, read without a check.
const asId = (value: unknown) => value as string

const UNDER_SAVE = 't.club_id in (select c.id from clubs c where c.save_id = $1)'
const squad = { versioned: true, loadWhere: UNDER_SAVE, loadOrder: 't.id' }

// Parents first, so every immediate FK is met as each table is written. The
// three pointers back into children are deferred instead (migration 0006).
const TABLES: readonly TableSpec[] = [
  {
    entity: 'save',
    table: 'saves',
    key: 'save',
    versioned: true,
    loadWhere: 't.id = $1',
    loadOrder: 't.id',
  },
  {
    entity: 'club',
    table: 'clubs',
    key: 'clubs',
    versioned: true,
    loadWhere: 't.save_id = $1',
    loadOrder: 't.id',
  },
  { entity: 'season', table: 'seasons', key: 'seasons', ...squad },
  { entity: 'player', table: 'players', key: 'players', ...squad },
  {
    entity: 'player_position',
    table: 'player_positions',
    key: 'player_positions',
    clubOf: (row, i) => i.ofPlayer.get(asId(row.player_id)),
    versioned: false,
    loadWhere: UNDER_SAVE,
    loadOrder: 't.player_id, t.slot_code',
  },
  { entity: 'formation', table: 'formations', key: 'formations', ...squad },
  {
    entity: 'formation_position',
    table: 'formation_positions',
    key: 'formation_positions',
    clubOf: (row, i) => i.ofFormation.get(asId(row.formation_id)),
    ...squad,
  },
  {
    entity: 'depth_slot',
    table: 'depth_slots',
    key: 'depth_slots',
    clubOf: (row, i) => i.ofFormationPosition.get(asId(row.formation_position_id)),
    ...squad,
  },
  {
    entity: 'transfer_plan',
    table: 'transfer_plans',
    key: 'transfer_plans',
    clubOf: (row, i) => i.ofSeason.get(asId(row.season_id)),
    ...squad,
  },
  {
    entity: 'transfer_plan_sale',
    table: 'transfer_plan_sales',
    key: 'transfer_plan_sales',
    clubOf: (row, i) => i.ofPlan.get(asId(row.plan_id)),
    ...squad,
  },
  {
    entity: 'transfer_plan_target',
    table: 'transfer_plan_targets',
    key: 'transfer_plan_targets',
    clubOf: (row, i) => i.ofPlan.get(asId(row.plan_id)),
    ...squad,
  },
]

// Every table but player_positions: the rows with an id and a version.
const VERSIONED = TABLES.filter((t) => t.versioned) as readonly (TableSpec & {
  entity: BatchEntity
})[]

// set_row_version() owns version and updated_at, and created_at is the
// column default: none of the three is taken from the client.
const SET_BY_SERVER = new Set(['version', 'created_at', 'updated_at'])

const columnsOf = (spec: TableSpec): string[] => {
  const fields = Object.keys(ENTITY_SCHEMAS[spec.entity].shape).filter((f) => !SET_BY_SERVER.has(f))
  return [...fields, 'user_id', ...(spec.clubOf ? ['club_id'] : [])]
}

const rowsOf = (doc: SaveBundle, spec: TableSpec): Row[] =>
  spec.key === 'save' ? [doc.save as Row] : (doc[spec.key as Collection] as Row[])

const clubIndex = (doc: SaveBundle): ClubIndex => {
  const ofFormation: ClubOf = new Map(doc.formations.map((r) => [r.id, r.club_id]))
  const ofSeason: ClubOf = new Map(doc.seasons.map((r) => [r.id, r.club_id]))
  return {
    ofPlayer: new Map(doc.players.map((r) => [r.id, r.club_id])),
    ofFormation,
    ofFormationPosition: new Map(
      doc.formation_positions.map((r) => [r.id, ofFormation.get(r.formation_id)]),
    ),
    ofSeason,
    ofPlan: new Map(doc.transfer_plans.map((r) => [r.id, ofSeason.get(r.season_id)])),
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
  const index = clubIndex(doc)
  const versions: WrittenVersion[] = []
  for (const spec of TABLES) {
    const rows = rowsOf(doc, spec)
    if (rows.length === 0) continue
    const columns = columnsOf(spec).join(', ')
    const payload = rows.map((row) => ({
      ...row,
      user_id: userId,
      ...(spec.clubOf ? { club_id: spec.clubOf(row, index) } : {}),
    }))
    const { rows: written } = await tx.query<{ id: string; version: string }>(
      `insert into ${spec.table} (${columns})
       select ${columns} from jsonb_populate_recordset(null::${spec.table}, $1::jsonb)
       ${spec.versioned ? 'returning id, version' : ''}`,
      [JSON.stringify(payload)],
    )
    if (spec.versioned) {
      for (const { id, version } of written) {
        versions.push({ entity: spec.entity as BatchEntity, id, version: Number(version) })
      }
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
    const ids = rowsOf(doc, spec).map((row) => asId(row.id))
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
  ${TABLES.map((spec) =>
    spec.key === 'save'
      ? `'save', (select to_jsonb(t) from saves t where ${spec.loadWhere})`
      : `'${spec.key}', coalesce((select jsonb_agg(to_jsonb(t) order by ${spec.loadOrder})
          from ${spec.table} t where ${spec.loadWhere}), '[]'::jsonb)`,
  ).join(',\n  ')}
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
