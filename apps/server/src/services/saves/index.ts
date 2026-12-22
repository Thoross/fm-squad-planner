import { Hono, type Context } from 'hono'
import type { DeleteSaveResult, SaveSummary } from '@thoross/fm-squad-planner-shared'
import type { Db, Tx } from '../../db/client.js'
import type { AuthedEnv } from '../../http/env.js'
import { addReadBytes, GLOBAL_KEY, hitLimits } from '../../db/rate-counters.js'
import {
  errorEnvelope,
  malformed,
  preconditionRequired,
  saveNotFound,
  storageFull,
} from '../../http/envelope.js'
import { jsonBody } from '../../http/jsonBody.js'
import { countedAs, rateLimited, type RateLimiting } from '../../http/rate-limit.js'
import type { Refusal } from '../../limits.js'
import { isUuid } from '../../utils/uuid.js'
import { applyBatch } from './batch.js'
import type { WriteBudget } from './batchKey.js'
import type { WriteOutcome } from './outcome.js'
import { createSave } from './create.js'
import { deleteSave } from './delete.js'
import { loadDocument } from './document.js'
import { etagOf, readRevision, readTags } from './revision.js'
import { readSnapshot } from './snapshot.js'

// The save routes (ADR 0009 §1). They are mounted in the API group, so the
// bearer step has run and c.get('userId') is the caller. Every query runs in
// withUser, and row-level security limits it to the caller's rows.

// If-None-Match against the save's ETag. `*` matches any save that exists
// (RFC 9110 §13.1.2).
const isCurrent = (header: string | undefined, revision: number): boolean => {
  const tags = readTags(header)
  return tags.wildcard || tags.revisions.has(revision)
}

// A write's body, read only as far as its batch key: an object with a UUID
// batch_id (ADR 0032 §1). Everything else is judged inside the transaction.
const keyedBody = async (
  c: Context<AuthedEnv>,
): Promise<{ batchId: string; body: Record<string, unknown> } | Response> => {
  const body = await jsonBody(c)
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return malformed(c, 'expected a JSON object')
  }
  const { batch_id: batchId } = body as Record<string, unknown>
  if (!isUuid(batchId)) return malformed(c, 'batch_id must be a UUID')
  return { batchId, body: body as Record<string, unknown> }
}

const respond = (c: Context<AuthedEnv>, outcome: WriteOutcome): Response => {
  switch (outcome.kind) {
    case 'key_reused':
      return errorEnvelope(c, 422, 'key_reused', 'batch_id was used for a different request')
    case 'not_found':
      return saveNotFound(c)
    case 'full':
      return storageFull(c, outcome.reason)
    case 'rate_limited':
      return rateLimited(c, outcome.refusal)
    case 'result':
      return c.json(outcome.result, outcome.status)
  }
}

type Budgeted =
  | { kind: 'refused'; refusal: Refusal }
  | { kind: 'read'; body: string; globalBytes: number }

type Read =
  | { kind: 'not_found' }
  | { kind: 'refused'; refusal: Refusal }
  | { kind: 'unchanged'; revision: number; clientIsCurrent: boolean }
  | { kind: 'loaded'; revision: number; body: string; globalBytes: number }

export const createSaves = (db: Db, limiting: RateLimiting) => {
  const { limits, now, signal } = limiting
  const saves = new Hono<AuthedEnv>()
  const writeBudget = (): WriteBudget => ({ at: now(), batchStoreBytes: limits.batchStoreBytes })

  // A read that carries a save-sized payload, loadSave's or getSnapshot's,
  // spends the read budgets (ADR 0023 §5). They are checked before the read and
  // charged with the response's bytes after it, so the read that crosses a
  // budget succeeds and the next is refused.
  const budgetedRead = async (
    tx: Tx,
    userId: string,
    at: Date,
    read: () => Promise<string>,
  ): Promise<Budgeted> => {
    const budgets = await hitLimits(
      tx,
      [
        { limit: limits.readBytes, key: userId, amount: 0 },
        { limit: limits.globalReadBytes, key: GLOBAL_KEY, amount: 0 },
      ],
      at,
    )
    signal(limits.globalReadBytes, budgets.totals[1]!)
    if (budgets.refusal !== undefined) return { kind: 'refused', refusal: budgets.refusal }
    const body = await read()
    const globalBytes = await addReadBytes(tx, limits.readBytes, Buffer.byteLength(body), at)
    return { kind: 'read', body, globalBytes }
  }

  // listSaves: every save the caller holds, oldest first, with is_active from
  // active_saves, and the active club and its active season where there is one.
  saves.get('/', async (c) => {
    const { rows } = await db.withUser(c.get('userId'), (tx) =>
      tx.query<Omit<SaveSummary, 'edited_at'> & { edited_at: Date }>(
        `select s.id, s.name, s.manager_name, s.save_type, s.game_label,
                r.edited_at, c.name as club_name, n.label as season_label,
                (a.save_id is not null) as is_active
           from saves s
           join save_revisions r on r.save_id = s.id
           left join clubs c on c.id = s.active_club_id
           left join seasons n on n.id = c.active_season_id
           left join active_saves a on a.save_id = s.id
          order by s.created_at, s.id`,
      ),
    )
    return c.json(rows)
  })

  // createSave: {batch_id, document} → BatchResult. Only the envelope is read
  // here; the document is hashed and validated inside the transaction.
  saves.post('/', countedAs('createSave'), async (c) => {
    const keyed = await keyedBody(c)
    if (keyed instanceof Response) return keyed
    return respond(
      c,
      await createSave(db, c.get('userId'), keyed.batchId, keyed.body['document'], writeBudget()),
    )
  })

  // applyBatch: Batch → BatchResult. A save id that is not a UUID is a save
  // the caller does not hold.
  saves.post('/:id/batches', countedAs('batches'), async (c) => {
    const saveId = c.req.param('id')
    if (!isUuid(saveId)) return saveNotFound(c)
    const keyed = await keyedBody(c)
    if (keyed instanceof Response) return keyed
    return respond(
      c,
      await applyBatch(db, c.get('userId'), saveId, keyed.batchId, keyed.body, writeBudget()),
    )
  })

  // loadSave and isCurrent. Hono answers HEAD from the GET route; the method
  // is still HEAD here, so a HEAD never loads. If-None-Match is compared
  // against the revision row before anything is loaded.
  //
  // Only a load spends the read budgets (budgetedRead): a HEAD or a 304 moves
  // no save bytes.
  saves.get('/:id', async (c) => {
    const saveId = c.req.param('id')
    if (!isUuid(saveId)) return saveNotFound(c)
    const userId = c.get('userId')
    const head = c.req.method === 'HEAD'
    const ifNoneMatch = c.req.header('If-None-Match')
    const at = now()

    const read = await db.withUser(userId, async (tx): Promise<Read> => {
      // A GET shares the revision row, so the document matches the ETag it is
      // sent with.
      const revision = await readRevision(tx, saveId, head ? undefined : 'share')
      if (revision === undefined) return { kind: 'not_found' }
      const clientIsCurrent = isCurrent(ifNoneMatch, revision)
      if (head || clientIsCurrent) return { kind: 'unchanged', revision, clientIsCurrent }

      const loaded = await budgetedRead(tx, userId, at, async () =>
        JSON.stringify(await loadDocument(tx, saveId, revision)),
      )
      if (loaded.kind === 'refused') return loaded
      return { kind: 'loaded', revision, body: loaded.body, globalBytes: loaded.globalBytes }
    })

    if (read.kind === 'not_found') return saveNotFound(c)
    if (read.kind === 'refused') return rateLimited(c, read.refusal)
    c.header('ETag', etagOf(read.revision))
    if (read.kind === 'unchanged') return c.body(null, read.clientIsCurrent ? 304 : 200)
    signal(limits.globalReadBytes, read.globalBytes)
    return c.body(read.body, 200, { 'Content-Type': 'application/json' })
  })

  // getSnapshot: the save's undo record as its batch stored it, or 200 with
  // null (ADR 0009 §6). A save the caller does not hold is 404 before any
  // budget is spent.
  saves.get('/:id/snapshot', async (c) => {
    const saveId = c.req.param('id')
    if (!isUuid(saveId)) return saveNotFound(c)
    const userId = c.get('userId')
    const at = now()

    const read = await db.withUser(userId, async (tx): Promise<Budgeted | undefined> => {
      if ((await readRevision(tx, saveId)) === undefined) return undefined
      return budgetedRead(tx, userId, at, async () =>
        JSON.stringify(await readSnapshot(tx, saveId)),
      )
    })

    if (read === undefined) return saveNotFound(c)
    if (read.kind === 'refused') return rateLimited(c, read.refusal)
    signal(limits.globalReadBytes, read.globalBytes)
    return c.body(read.body, 200, { 'Content-Type': 'application/json' })
  })

  // deleteSave: DELETE + If-Match → 204 (ADR 0009 §5). A moved revision is
  // 409 with the current one, which the client reloads and confirms again. An
  // If-Match that names no revision is 428 before the save is read; `*` would
  // be an unconditional delete, so it names none. A retry after success finds
  // no save: a harmless 404.
  saves.delete('/:id', async (c) => {
    const saveId = c.req.param('id')
    if (!isUuid(saveId)) return saveNotFound(c)
    const { revisions } = readTags(c.req.header('If-Match'))
    if (revisions.size === 0) return preconditionRequired(c)

    const outcome = await deleteSave(db, c.get('userId'), saveId, revisions)
    if (outcome.kind === 'not_found') return saveNotFound(c)
    if (outcome.kind === 'conflict') {
      c.header('ETag', etagOf(outcome.revision))
      const body: Extract<DeleteSaveResult, { outcome: 'conflict' }> = {
        outcome: 'conflict',
        revision: outcome.revision,
      }
      return c.json(body, 409)
    }
    return c.body(null, 204)
  })

  return saves
}
