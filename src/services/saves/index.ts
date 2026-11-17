import { Hono } from 'hono'
import type { SaveSummary } from '@thoross/fm-squad-planner-shared'
import type { Db } from '../../db/client.js'
import type { AuthedEnv } from '../../http/env.js'
import { errorEnvelope, malformed, saveNotFound } from '../../http/envelope.js'
import { jsonBody } from '../../http/jsonBody.js'
import { isUuid } from '../../utils/uuid.js'
import { createSave } from './create.js'
import { loadDocument } from './document.js'

// The save routes (ADR 0009 §1). They are mounted in the API group, so the
// bearer step has run and c.get('userId') is the caller. Every query runs in
// withUser, and row-level security limits it to the caller's rows.

// If-None-Match against the save's ETag, `"<revision>"`. A weak tag compares
// as its strong form, and `*` matches any save that exists (RFC 9110 §13.1.2).
const isCurrent = (header: string | undefined, revision: number): boolean =>
  header !== undefined &&
  header.split(',').some((tag) => {
    const value = tag.trim()
    return value === '*' || value.replace(/^W\//, '') === `"${revision}"`
  })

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

  // createSave: {batch_id, document} → BatchResult. Only the envelope is read
  // here; the document is hashed and validated inside the transaction.
  saves.post('/', async (c) => {
    const body = await jsonBody(c)
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return malformed(c, 'expected a JSON object')
    }
    const { batch_id: batchId, document } = body as Record<string, unknown>
    if (!isUuid(batchId)) return malformed(c, 'batch_id must be a UUID')

    const outcome = await createSave(db, c.get('userId'), batchId, document)
    if (outcome.kind === 'key_reused') {
      return errorEnvelope(c, 422, 'key_reused', 'batch_id was used for a different request')
    }
    return c.json(outcome.result, outcome.status)
  })

  // loadSave and isCurrent. Hono answers HEAD from the GET route; the method
  // is still HEAD here, so a HEAD never loads. If-None-Match is compared
  // against the revision row before anything is loaded.
  saves.get('/:id', async (c) => {
    const saveId = c.req.param('id')
    if (!isUuid(saveId)) return saveNotFound(c)
    const head = c.req.method === 'HEAD'
    const ifNoneMatch = c.req.header('If-None-Match')

    const found = await db.withUser(c.get('userId'), async (tx) => {
      // FOR SHARE holds off a concurrent batch's revision bump until the load
      // is read, so the document matches the ETag it is sent with.
      const { rows } = await tx.query<{ revision: string }>(
        `select revision from save_revisions where save_id = $1${head ? '' : ' for share'}`,
        [saveId],
      )
      if (rows.length === 0) return undefined
      const revision = Number(rows[0]!.revision)
      const current = isCurrent(ifNoneMatch, revision)
      if (head || current) return { revision, current, loaded: undefined }
      return { revision, current, loaded: await loadDocument(tx, saveId, revision) }
    })

    if (found === undefined) return saveNotFound(c)
    c.header('ETag', `"${found.revision}"`)
    if (found.loaded === undefined) {
      return c.body(null, found.current ? 304 : 200)
    }
    return c.json(found.loaded)
  })

  return saves
}
