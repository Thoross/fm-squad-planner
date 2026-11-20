import { Hono } from 'hono'
import { capacityCheckRequestSchema } from '@thoross/fm-squad-planner-shared'
import type { Db } from '../../db/client.js'
import type { AuthedEnv } from '../../http/env.js'
import { malformed, storageFull } from '../../http/envelope.js'
import { jsonBody } from '../../http/jsonBody.js'
import { countedAs } from '../../http/rate-limit.js'
import { STORAGE_CAP } from '../../limits.js'
import { countSaves, measureAccount } from '../saves/capacity.js'
import type { FullReason } from '../saves/outcome.js'

// checkCapacity: POST /v1/capacity-check {bytes} → 204 or 507 (ADR 0022 §3).
//
// Whether a save of `bytes` would fit, by the server's own measure, so the
// client can refuse an import before it sends one. Advisory: createSave
// enforces both limits itself, so this takes no account lock.
export const createCapacityCheck = (db: Db) => {
  const capacityCheck = new Hono<AuthedEnv>()

  capacityCheck.post('/', countedAs('capacityCheck'), async (c) => {
    const parsed = capacityCheckRequestSchema.safeParse(await jsonBody(c))
    if (!parsed.success) return malformed(c, 'bytes must be a non-negative integer')

    const reason = await db.withUser(c.get('userId'), async (tx): Promise<FullReason | null> => {
      if ((await countSaves(tx)) >= STORAGE_CAP.saves) return 'save_count'
      if ((await measureAccount(tx)) + parsed.data.bytes > STORAGE_CAP.bytes) return 'bytes'
      return null
    })
    return reason === null ? c.body(null, 204) : storageFull(c, reason)
  })

  return capacityCheck
}
