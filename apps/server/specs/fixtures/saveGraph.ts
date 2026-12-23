// A whole save document graph for one user, written as the owner role so RLS
// does not apply. One row in every user table, so the RLS matrix and the
// schema-integrity specs have real rows to aim at. Every spec creates its own
// users and graphs; nothing depends on local-db/seed.sql.

import { createHash, randomUUID } from 'node:crypto'
import type pg from 'pg'
import {
  inPossessionRolesOf,
  outOfPossessionRolesOf,
} from '@thoross/fm-squad-planner-shared/catalogue'

export interface SaveGraph {
  userId: string
  saveId: string
  clubId: string
  seasonId: string
  playerId: string
  formationId: string
  formationPositionId: string
  depthSlotId: string
  planId: string
  saleId: string
  targetId: string
  batchId: string
}

// Every user table the graph writes a row to. The matrix checks this against
// the catalog, so a new user table without a fixture row fails it.
export const GRAPH_TABLES = [
  'saves',
  'clubs',
  'seasons',
  'players',
  'player_positions',
  'formations',
  'formation_positions',
  'depth_slots',
  'transfer_plans',
  'transfer_plan_sales',
  'transfer_plan_targets',
  'applied_batches',
  'save_revisions',
  'active_saves',
  'snapshots',
] as const

const CENTRE_BACK = 'Centre-Back'

export const createUser = async (client: pg.Client): Promise<string> => {
  const { rows } = await client.query<{ id: string }>(
    'insert into users (subject) values ($1) returning id',
    [`kp_test_${randomUUID()}`],
  )
  return rows[0]!.id
}

// Deleting the user cascades through every table the graph wrote.
export const deleteUsers = async (client: pg.Client, userIds: string[]): Promise<void> => {
  await client.query('delete from users where id = any($1::uuid[])', [userIds])
}

export const seedSaveGraph = async (client: pg.Client, userId: string): Promise<SaveGraph> => {
  const g: SaveGraph = {
    userId,
    saveId: randomUUID(),
    clubId: randomUUID(),
    seasonId: randomUUID(),
    playerId: randomUUID(),
    formationId: randomUUID(),
    formationPositionId: randomUUID(),
    depthSlotId: randomUUID(),
    planId: randomUUID(),
    saleId: randomUUID(),
    targetId: randomUUID(),
    batchId: randomUUID(),
  }
  const q = (sql: string, params: unknown[]) => client.query(sql, params)

  await q(
    `insert into saves (id, user_id, name, manager_name, save_type, game_label)
     values ($1, $2, 'Save', 'Manager', 'single_club', 'FM26')`,
    [g.saveId, userId],
  )
  await q(
    `insert into clubs (id, save_id, user_id, name, tenure_start)
     values ($1, $2, $3, 'Club', '2025-07-01')`,
    [g.clubId, g.saveId, userId],
  )
  await q(
    `insert into seasons (id, club_id, user_id, label, start_date, end_date)
     values ($1, $2, $3, '2025/26', '2025-07-01', '2026-06-30')`,
    [g.seasonId, g.clubId, userId],
  )
  await q(
    `insert into players (id, club_id, user_id, name, nationality, best_position, playing_time,
       current_ability_stars, current_ability_scale, potential_floor, potential_ceiling)
     values ($1, $2, $3, 'Player', 'GB-ENG', 'DC', 'star_player', 3.5, 'first_team', 3, 4)`,
    [g.playerId, g.clubId, userId],
  )
  await q(
    `insert into player_positions (player_id, slot_code, club_id, user_id)
     values ($1, 'DC', $2, $3)`,
    [g.playerId, g.clubId, userId],
  )
  await q(`insert into formations (id, club_id, user_id, name) values ($1, $2, $3, '4-4-2')`, [
    g.formationId,
    g.clubId,
    userId,
  ])
  await q(
    `insert into formation_positions (id, formation_id, club_id, user_id, slot_code,
       position_group, in_possession_role, out_of_possession_role)
     values ($1, $2, $3, $4, 'DC', $5, $6, $7)`,
    [
      g.formationPositionId,
      g.formationId,
      g.clubId,
      userId,
      CENTRE_BACK,
      inPossessionRolesOf(CENTRE_BACK)[0],
      outOfPossessionRolesOf(CENTRE_BACK)[0],
    ],
  )
  await q(
    `insert into depth_slots (id, formation_position_id, player_id, club_id, user_id, rank)
     values ($1, $2, $3, $4, $5, 1)`,
    [g.depthSlotId, g.formationPositionId, g.playerId, g.clubId, userId],
  )
  await q(`insert into transfer_plans (id, season_id, club_id, user_id) values ($1, $2, $3, $4)`, [
    g.planId,
    g.seasonId,
    g.clubId,
    userId,
  ])
  await q(
    `insert into transfer_plan_sales (id, plan_id, player_id, club_id, user_id)
     values ($1, $2, $3, $4, $5)`,
    [g.saleId, g.planId, g.playerId, g.clubId, userId],
  )
  await q(
    `insert into transfer_plan_targets (id, plan_id, club_id, user_id, name)
     values ($1, $2, $3, $4, 'Target')`,
    [g.targetId, g.planId, g.clubId, userId],
  )
  await q(`update saves set active_club_id = $2 where id = $1`, [g.saveId, g.clubId])
  await q(`update clubs set active_season_id = $2, active_formation_id = $3 where id = $1`, [
    g.clubId,
    g.seasonId,
    g.formationId,
  ])
  await q(
    `insert into applied_batches (user_id, batch_id, request_hash, response)
     values ($1, $2, $3, '{}')`,
    [userId, g.batchId, createHash('sha256').update(g.batchId).digest()],
  )
  await q(`insert into save_revisions (save_id, user_id) values ($1, $2)`, [g.saveId, userId])
  await q(`insert into active_saves (user_id, save_id) values ($1, $2)`, [userId, g.saveId])
  await q(`insert into snapshots (save_id, user_id, record) values ($1, $2, '{}')`, [
    g.saveId,
    userId,
  ])
  return g
}
