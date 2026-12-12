import { Hono } from 'hono'
import { setActiveSaveRequestSchema } from '@thoross/fm-squad-planner-shared'
import type { Db } from '../../db/client.js'
import { isForeignKeyViolation } from '../../db/errors.js'
import type { AuthedEnv } from '../../http/env.js'
import { malformed, saveNotFound } from '../../http/envelope.js'
import { jsonBody } from '../../http/jsonBody.js'

// setActiveSave: PUT /v1/active-save {save_id} → 204 (ADR 0009 §4).
//
// Unconditional, last-write-wins and idempotent, with no batch key: it is a
// preference about which save opens first, not data. It writes only the
// caller's active_saves row, so no save's version or revision moves.
export const createActiveSave = (db: Db) => {
  const activeSave = new Hono<AuthedEnv>()

  activeSave.put('/', async (c) => {
    const parsed = setActiveSaveRequestSchema.safeParse(await jsonBody(c))
    if (!parsed.success) return malformed(c, 'save_id must be a UUID')

    const userId = c.get('userId')
    try {
      await db.withUser(userId, (tx) =>
        tx.query(
          `insert into active_saves (user_id, save_id) values ($1, $2)
           on conflict (user_id) do update set save_id = excluded.save_id`,
          [userId, parsed.data.save_id],
        ),
      )
    } catch (error) {
      // The composite FK (save_id, user_id) admits only the caller's own saves,
      // so a missing save and another user's fail alike.
      if (isForeignKeyViolation(error)) return saveNotFound(c)
      throw error
    }
    return c.body(null, 204)
  })

  return activeSave
}
