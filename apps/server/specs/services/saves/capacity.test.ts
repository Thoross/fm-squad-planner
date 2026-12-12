import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { createDb, type Db, type Tx } from '@/db/client.ts'
import { STORAGE_CAP } from '@/limits.ts'
import { DOCUMENT_TABLES, measureAccount } from '@/services/saves/capacity.ts'
import { fullSave, newSave } from '../../fixtures/saveDocument.ts'
import { deleteSubjects, signIn, type SignedIn } from '../../fixtures/signedIn.ts'
import { startTestIssuer, type TestIssuer } from '../../fixtures/testIssuer.ts'

// The storage cap on writes (ADR 0022, as widened by ADR 0023 §4): at most 3
// saves and 10 MiB of document bytes per account, measured in the write's
// transaction, refused with 507 and a rollback, under lock_account().
const appUrl = process.env.PGBOUNCER_APP_URL
const directUrl = process.env.APP_DATABASE_URL
const ownerUrl = process.env.TEST_DATABASE_URL

const CAP = STORAGE_CAP.bytes

describe.skipIf(!appUrl || !directUrl || !ownerUrl)('the storage cap', () => {
  let db: Db
  let direct: Db
  let owner: pg.Client
  let issuer: TestIssuer
  const subjects: string[] = []

  const user = async (database: Db = db): Promise<SignedIn> => {
    const signedIn = await signIn(database, issuer)
    subjects.push(signedIn.subject)
    return signedIn
  }

  const create = (caller: SignedIn, document: unknown, batchId: string = randomUUID()) =>
    caller.call('/v1/saves', { method: 'POST', body: { batch_id: batchId, document } })

  const seeded = async (caller: SignedIn): Promise<SaveBundle> => {
    const doc = fullSave()
    expect((await create(caller, doc)).status).toBe(201)
    return doc
  }

  const send = (caller: SignedIn, saveId: string, writes: object[]) =>
    caller.call(`/v1/saves/${saveId}/batches`, {
      method: 'POST',
      body: { batch_id: randomUUID(), writes },
    })

  const versionOf = async (playerId: string) => {
    const { rows } = await owner.query<{ version: string }>(
      'select version from players where id = $1',
      [playerId],
    )
    return Number(rows[0]!.version)
  }

  // An update of one of the fixture's players, at its current version. The
  // fixture's sided best positions are sent as their base, as batch.test.ts
  // explains.
  const BASE: Record<string, string> = { DCR: 'DC', MCR: 'MC' }
  const playerUpdate = async (doc: SaveBundle, index: number, fields: object) => {
    const player = doc.players[index]!
    return {
      op: 'update',
      entity: 'player',
      row: {
        ...player,
        best_position: BASE[player.best_position ?? ''] ?? player.best_position,
        ...fields,
        version: await versionOf(player.id),
      },
    }
  }

  const measure = async (caller: SignedIn) =>
    db.withUser(await caller.userId(owner), (tx) => measureAccount(tx))

  // Pads the first player's notes, as the owner, until the account measures
  // `target` bytes. Exact but for updated_at, whose printed fraction can lose a
  // trailing zero or two, so tests leave a margin of tens of bytes.
  const fillTo = async (caller: SignedIn, doc: SaveBundle, target: number) => {
    const playerId = doc.players[0]!.id
    await owner.query(`update players set notes = '' where id = $1`, [playerId])
    const base = await measure(caller)
    await owner.query(`update players set notes = repeat('x', $2) where id = $1`, [
      playerId,
      target - base,
    ])
  }

  const notesOf = async (playerId: string) => {
    const { rows } = await owner.query<{ length: number | null }>(
      'select length(notes) as length from players where id = $1',
      [playerId],
    )
    return rows[0]!.length
  }

  const savesOf = async (caller: SignedIn) => {
    const { rows } = await owner.query('select 1 from saves where user_id = $1', [
      await caller.userId(owner),
    ])
    return rows.length
  }

  const keysOf = async (caller: SignedIn) => {
    const { rows } = await owner.query('select 1 from applied_batches where user_id = $1', [
      await caller.userId(owner),
    ])
    return rows.length
  }

  const fullBody = (reason: 'save_count' | 'bytes') => ({
    error: { kind: 'full', reason, message: expect.any(String) },
  })

  // Every query text a caller's writes send, in order.
  const recording = (texts: string[]): Db => ({
    ...db,
    withUser: (userId, fn) =>
      db.withUser(userId, (tx) =>
        fn({
          query: (text, params) => {
            texts.push(text)
            return tx.query(text, params)
          },
        } satisfies Tx),
      ),
  })

  // Holds a lock on the caller's users row while `requests` start, and answers
  // whether all of them were still waiting after 300 ms, and their responses
  // once it is released.
  //
  // `no key update` conflicts with lock_account()'s FOR UPDATE but not with
  // the FOR KEY SHARE a foreign-key check takes, so a write waits on it only
  // if it takes the account lock. `update` also blocks those checks, so a
  // write without the account lock would get past its reads and stop only at
  // its inserts.
  const holdingLock = async (
    caller: SignedIn,
    mode: 'no key update' | 'update',
    requests: () => Promise<Response>[],
  ) => {
    const locker = new pg.Client({ connectionString: ownerUrl })
    await locker.connect()
    try {
      await locker.query('begin')
      await locker.query(`select 1 from users where id = $1 for ${mode}`, [
        await caller.userId(owner),
      ])
      const pending = Promise.all(requests())
      const waited = await Promise.race([
        pending.then(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 300)),
      ])
      await locker.query('commit')
      return { waited, responses: await pending }
    } finally {
      await locker.end()
    }
  }

  beforeAll(async () => {
    db = createDb(appUrl!)
    direct = createDb(directUrl!)
    owner = new pg.Client({ connectionString: ownerUrl })
    await owner.connect()
    issuer = await startTestIssuer()
  })

  afterAll(async () => {
    await deleteSubjects(owner, subjects)
    await owner.end()
    await db.close()
    await direct.close()
    await issuer.close()
  })

  describe('the measure', () => {
    it('is the row_to_json byte sum over the eleven save-document tables', async () => {
      const caller = await user()
      await seeded(caller)
      const userId = await caller.userId(owner)

      let expected = 0
      for (const table of DOCUMENT_TABLES) {
        const { rows } = await owner.query<{ bytes: string }>(
          `select coalesce(sum(octet_length(row_to_json(t)::text)), 0) as bytes
             from ${table} t where t.user_id = $1`,
          [userId],
        )
        expected += Number(rows[0]!.bytes)
      }

      expect(DOCUMENT_TABLES).toHaveLength(11)
      expect(await measure(caller)).toBe(expected)
      expect(expected).toBeGreaterThan(0)
    })

    it('grows with the notes text, byte for byte', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      await owner.query(`update players set notes = '' where id = $1`, [doc.players[0]!.id])
      const before = await measure(caller)

      await owner.query(`update players set notes = 'é' || repeat('x', 999) where id = $1`, [
        doc.players[0]!.id,
      ])

      // é is two bytes in UTF-8.
      expect(Math.abs((await measure(caller)) - before - 1001)).toBeLessThan(8)
    })

    it('does not count snapshots or the bookkeeping tables', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      const userId = await caller.userId(owner)
      const before = await measure(caller)

      await owner.query(
        `insert into snapshots (save_id, user_id, record)
         values ($1, $2, jsonb_build_object('pad', repeat('s', 100000)))`,
        [doc.save.id, userId],
      )
      await owner.query(
        `insert into applied_batches (user_id, batch_id, request_hash, response)
         values ($1, $2, sha256('x'), to_jsonb(repeat('b', 100000)))`,
        [userId, randomUUID()],
      )
      await owner.query('insert into active_saves (user_id, save_id) values ($1, $2)', [
        userId,
        doc.save.id,
      ])
      await owner.query('update save_revisions set revision = 123456789 where save_id = $1', [
        doc.save.id,
      ])

      expect(await measure(caller)).toBe(before)
    })

    it("counts only the caller's own rows", async () => {
      const caller = await user()
      await seeded(caller)
      const other = await user()
      const theirs = await seeded(other)
      const before = await measure(caller)

      await owner.query(`update players set notes = repeat('x', 100000) where id = $1`, [
        theirs.players[0]!.id,
      ])

      expect(await measure(caller)).toBe(before)
    })
  })

  describe('createSave', () => {
    it('refuses a fourth save with 507 save_count and creates nothing', async () => {
      const caller = await user()
      for (let i = 0; i < STORAGE_CAP.saves; i++) {
        expect((await create(caller, newSave())).status).toBe(201)
      }
      const keys = await keysOf(caller)

      const res = await create(caller, newSave())

      expect(res.status).toBe(507)
      expect(await res.json()).toEqual(fullBody('save_count'))
      expect(await savesOf(caller)).toBe(STORAGE_CAP.saves)
      expect(await keysOf(caller)).toBe(keys)
    })

    it('refuses a save that takes the account over 10 MiB with 507 bytes and creates nothing', async () => {
      const caller = await user()
      const doc = newSave()
      const big = { ...doc, players: [{ ...doc.players[0]!, notes: 'x'.repeat(CAP) }] }

      const res = await create(caller, big)

      expect(res.status).toBe(507)
      expect(await res.json()).toEqual(fullBody('bytes'))
      expect(await savesOf(caller)).toBe(0)
      expect(await keysOf(caller)).toBe(0)
    })

    it('accepts a save that leaves the account just under 10 MiB', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      await fillTo(caller, doc, CAP - 5000)

      expect((await create(caller, newSave())).status).toBe(201)
    })

    it('waits on the account lock', async () => {
      const caller = await user()
      await caller.call('/v1/saves')

      const { waited, responses } = await holdingLock(caller, 'no key update', () => [
        create(caller, newSave()),
      ])

      expect(waited).toBe(true)
      expect(responses.map((res) => res.status)).toEqual([201])
    })

    it('lets only one of two concurrent creates take the third place', async () => {
      const caller = await user(direct)
      for (let i = 0; i < STORAGE_CAP.saves - 1; i++) {
        expect((await create(caller, newSave())).status).toBe(201)
      }

      // Both start while the account's row is held, so without the account
      // lock each would count 2 saves before either inserts.
      const { responses } = await holdingLock(caller, 'update', () => [
        create(caller, newSave()),
        create(caller, newSave()),
      ])

      expect(responses.map((res) => res.status).sort()).toEqual([201, 507])
      expect(await savesOf(caller)).toBe(STORAGE_CAP.saves)
    })
  })

  describe('applyBatch', () => {
    it('refuses a batch that takes the account over 10 MiB with 507 bytes and rolls it back', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      await fillTo(caller, doc, CAP - 200)
      const keys = await keysOf(caller)

      const res = await send(caller, doc.save.id, [
        await playerUpdate(doc, 1, { notes: 'y'.repeat(400) }),
      ])

      expect(res.status).toBe(507)
      expect(await res.json()).toEqual(fullBody('bytes'))
      expect(await notesOf(doc.players[1]!.id)).toBeNull()
      expect(await keysOf(caller)).toBe(keys)
      const { rows } = await owner.query('select revision from save_revisions where save_id = $1', [
        doc.save.id,
      ])
      expect(rows).toEqual([{ revision: '0' }])
    })

    it('accepts a growing batch that stays under 10 MiB', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      await fillTo(caller, doc, CAP - 1000)

      const res = await send(caller, doc.save.id, [
        await playerUpdate(doc, 1, { notes: 'y'.repeat(400) }),
      ])

      expect(res.status).toBe(200)
    })

    it('accepts a shrinking edit to an account already over 10 MiB', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      await fillTo(caller, doc, CAP + 1000)

      const res = await send(caller, doc.save.id, [
        await playerUpdate(doc, 0, {
          notes: 'x'.repeat((await notesOf(doc.players[0]!.id))! - 500),
        }),
      ])

      expect(res.status).toBe(200)
      expect(await measure(caller)).toBeGreaterThan(CAP)
    })

    it('refuses a growing edit to an account already over 10 MiB', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      await fillTo(caller, doc, CAP + 1000)

      const res = await send(caller, doc.save.id, [
        await playerUpdate(doc, 1, { notes: 'y'.repeat(100) }),
      ])

      expect(res.status).toBe(507)
      expect(await res.json()).toEqual(fullBody('bytes'))
    })

    it('applies a pure-delete batch over 10 MiB without measuring, under the account lock', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      await fillTo(caller, doc, CAP + 1000)
      const texts: string[] = []
      const watched = await signIn(recording(texts), issuer, caller.subject)

      const res = await send(watched, doc.save.id, [
        {
          op: 'delete',
          entity: 'transfer_plan_sale',
          id: doc.transfer_plan_sales[0]!.id,
          version: 1,
        },
      ])

      expect(res.status).toBe(200)
      expect(texts.some((text) => text.includes('lock_account()'))).toBe(true)
      expect(texts.some((text) => text.includes('row_to_json'))).toBe(false)
    })

    it('measures a batch with any write that is not a delete', async () => {
      const caller = await user()
      const doc = await seeded(caller)
      const texts: string[] = []
      const watched = await signIn(recording(texts), issuer, caller.subject)

      const res = await send(watched, doc.save.id, [
        {
          op: 'delete',
          entity: 'transfer_plan_sale',
          id: doc.transfer_plan_sales[0]!.id,
          version: 1,
        },
        await playerUpdate(doc, 1, { age: 30 }),
      ])

      expect(res.status).toBe(200)
      expect(texts.filter((text) => text.includes('row_to_json'))).toHaveLength(2)
    })

    it('waits on the account lock, a pure-delete batch included', async () => {
      const caller = await user()
      const doc = await seeded(caller)

      const { waited, responses } = await holdingLock(caller, 'no key update', () => [
        send(caller, doc.save.id, [
          {
            op: 'delete',
            entity: 'transfer_plan_sale',
            id: doc.transfer_plan_sales[0]!.id,
            version: 1,
          },
        ]),
      ])

      expect(waited).toBe(true)
      expect(responses.map((res) => res.status)).toEqual([200])
    })

    it('lets only one of two concurrent growing batches on different saves pass the cap', async () => {
      const caller = await user(direct)
      const first = await seeded(caller)
      const second = await seeded(caller)
      await fillTo(caller, first, CAP - 300)

      const writes = [
        await playerUpdate(first, 1, { notes: 'y'.repeat(200) }),
        await playerUpdate(second, 1, { notes: 'y'.repeat(200) }),
      ]

      // Each fits alone; together they would not. Both start while the
      // account's row is held, so both are waiting when it is released.
      const { responses: answers } = await holdingLock(caller, 'no key update', () => [
        send(caller, first.save.id, [writes[0]!]),
        send(caller, second.save.id, [writes[1]!]),
      ])

      expect(answers.map((res) => res.status).sort()).toEqual([200, 507])
      expect(await measure(caller)).toBeLessThanOrEqual(CAP)
    })
  })
})
