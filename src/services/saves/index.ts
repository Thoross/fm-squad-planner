import { Hono } from 'hono'
import type { SaveSummary } from '@thoross/fm-squad-planner-shared'
import type { Db } from '../../db/client.js'
import type { AuthedEnv } from '../../http/env.js'

// The save routes (ADR 0009 §1). They are mounted in the API group, so the
// bearer step has run and c.get('userId') is the caller. Every query runs in
// withUser, and row-level security limits it to the caller's rows.
export const createSaves = (db: Db) => {
  const saves = new Hono<AuthedEnv>()

  // listSaves: every save the caller holds, with is_active from active_saves.
  saves.get('/', async (c) => {
    const { rows } = await db.withUser(c.get('userId'), (tx) =>
      tx.query<SaveSummary>(
        `select s.id, s.manager_name, s.save_type, s.game_label,
                (a.save_id is not null) as is_active
           from saves s
           left join active_saves a on a.save_id = s.id
          order by s.created_at, s.id`,
      ),
    )
    return c.json(rows)
  })

  return saves
}
