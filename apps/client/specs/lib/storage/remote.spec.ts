// The remote store's mapping and retries (ADR 0002 §§3, 4, server ADR 0009)
// over a scripted `fetch`. That the API really answers this way is the
// conformance run's to show (remote.conformance.spec.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { StorageError, WIRE_VERSION, type StorageErrorKind } from '@thoross/fm-squad-planner-shared'
import { isGone, openRemoteStore } from '#lib/storage/remote.ts'
import { SessionError } from '#lib/auth/token-source.ts'
import { batch, snapshotFor, season } from './testing/fixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id, player } from '#specs/fixtures/utils.ts'

const api = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>()
const outdated = vi.fn()
const open = () => openRemoteStore({ fetch: api }, outdated)

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })
const empty = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers })
const refusal = (
  status: number,
  error: Record<string, unknown>,
  headers: Record<string, string> = {},
) => json(status, { error: { message: 'for the logs', ...error } }, headers)
const notFound = () => refusal(404, { kind: 'not_found' })

const saveId = id()
const call = (index = 0) => {
  const [path, init = {}] = api.mock.calls[index]
  return { path, init, headers: new Headers(init.headers) }
}
const aBatch = () =>
  batch([{ op: 'update', entity: 'player', row: { ...player(id()), version: 1 } }])
const applied = (batchId: string) =>
  ({ outcome: 'applied', batch_id: batchId, revision: 4, versions: [] }) as const

/** Run every back-off and timeout, and give what the call rejected with. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  const settled = promise.then(
    () => 'resolved',
    (error: unknown) => error,
  )
  await vi.runAllTimersAsync()
  return settled
}

async function kindOf(promise: Promise<unknown>): Promise<StorageErrorKind | undefined> {
  const error = await rejection(promise)
  expect(error).toBeInstanceOf(StorageError)
  return (error as StorageError).kind
}

/** An API that never answers, and gives up when the request is aborted. */
const hangs = (_path: string, init?: RequestInit) =>
  new Promise<Response>((_, reject) => {
    init!.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
  })

beforeEach(() => {
  vi.useFakeTimers()
  api.mockReset()
  outdated.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the requests', () => {
  it('sends the wire version on every one, and never asks for cookies', async () => {
    api.mockImplementation(async (_path, init) =>
      init?.method === 'HEAD' ? empty(304) : notFound(),
    )
    const store = open()

    await rejection(store.listSaves())
    await rejection(store.loadSave(saveId))
    await rejection(store.createSave(newSave(), id()))
    await rejection(store.deleteSave(saveId, 1))
    await rejection(store.setActiveSave(saveId))
    await rejection(store.isCurrent(saveId, 1))
    await rejection(store.applyBatch(saveId, aBatch()))
    await rejection(store.getSnapshot(saveId))
    await rejection(store.checkCapacity(newSave()))

    expect(api).toHaveBeenCalledTimes(9)
    for (const index of api.mock.calls.keys()) {
      expect(call(index).headers.get('FMSP-Wire')).toBe(String(WIRE_VERSION))
      expect(call(index).init.credentials).not.toBe('include')
    }
  })
})

describe('listSaves', () => {
  const summary = {
    id: saveId,
    name: 'Test',
    manager_name: 'Test Manager',
    save_type: 'single_club',
    game_label: 'FM26',
    edited_at: '2026-12-01T09:00:00.000Z',
    club_name: null,
    season_label: null,
    is_active: true,
  }

  it('returns the summaries', async () => {
    api.mockResolvedValue(json(200, [summary]))

    expect(await open().listSaves()).toEqual([summary])
    expect(call()).toMatchObject({ path: '/v1/saves', init: { method: 'GET' } })
  })

  it('is unavailable when the answer is not one the API gives', async () => {
    api.mockImplementation(async () => new Response('<h1>Sign in to the wifi</h1>'))

    expect(await kindOf(open().listSaves())).toBe('unavailable')
  })
})

describe('loadSave', () => {
  const document = newSave()

  it.each(['"7"', 'W/"7"'])('takes the revision from the ETag %s', async (etag) => {
    api.mockResolvedValue(json(200, { revision: 6, document }, { ETag: etag }))

    expect(await open().loadSave(saveId)).toEqual({ revision: 7, document })
    expect(call().path).toBe(`/v1/saves/${saveId}`)
  })

  it('takes it from the body when a proxy dropped the ETag', async () => {
    api.mockResolvedValue(json(200, { revision: 6, document }))

    expect((await open().loadSave(saveId)).revision).toBe(6)
  })

  it('is unavailable for a save that is not there, without asking again', async () => {
    api.mockImplementation(async () => notFound())

    expect(await kindOf(open().loadSave(saveId))).toBe('unavailable')
    expect(api).toHaveBeenCalledTimes(1)
  })
})

describe('createSave and applyBatch', () => {
  it('sends the document under its key', async () => {
    const document = newSave()
    const key = id()
    api.mockResolvedValue(json(201, applied(key)))

    expect(await open().createSave(document, key)).toEqual(applied(key))
    expect(call()).toMatchObject({ path: '/v1/saves', init: { method: 'POST' } })
    expect(call().headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(call().init.body as string)).toEqual({ batch_id: key, document })
  })

  it('is one attempt for an upload, which has retries of its own', async () => {
    api.mockResolvedValue(empty(503))

    expect(await kindOf(open().createSave(newSave(), id(), []))).toBe('unavailable')
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('returns a conflict and an invalid as values', async () => {
    const edit = aBatch()
    const conflict = {
      outcome: 'conflict',
      batch_id: edit.batch_id,
      revision: 9,
      rows: [{ reason: 'gone', entity: 'player', id: id() }],
    }
    const invalid = { outcome: 'invalid', batch_id: edit.batch_id, rejections: [] }
    api.mockResolvedValueOnce(json(409, conflict)).mockResolvedValueOnce(json(422, invalid))
    const store = open()

    expect(await store.applyBatch(saveId, edit)).toEqual(conflict)
    expect(await store.applyBatch(saveId, edit)).toEqual(invalid)
    expect(call().path).toBe(`/v1/saves/${saveId}/batches`)
    expect(JSON.parse(call().init.body as string)).toEqual(edit)
  })

  it('answers a batch on a save that is not there as the local store does', async () => {
    const edit = aBatch()
    api.mockResolvedValue(notFound())

    expect(await open().applyBatch(saveId, edit)).toEqual({
      outcome: 'conflict',
      batch_id: edit.batch_id,
      revision: 0,
      rows: [{ reason: 'gone', entity: 'save', id: saveId }],
    })
  })

  it('does not take a 404 from anything but the API for a missing save', async () => {
    api.mockImplementation(async () => empty(404))

    expect(await kindOf(open().applyBatch(saveId, aBatch()))).toBe('unavailable')
  })

  it.each(['key_reused', 'malformed'])('throws %s as a bug, not a failure', async (kind) => {
    api.mockImplementation(async () => refusal(422, { kind }))

    const error = await rejection(open().applyBatch(saveId, aBatch()))

    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(StorageError)
    expect(String(error)).toContain(kind)
    expect(api).toHaveBeenCalledTimes(1)
  })
})

describe('deleteSave', () => {
  it('names the revision it was confirmed at', async () => {
    api.mockResolvedValue(empty(204))

    expect(await open().deleteSave(saveId, 7)).toEqual({ outcome: 'deleted' })
    expect(call()).toMatchObject({ path: `/v1/saves/${saveId}`, init: { method: 'DELETE' } })
    expect(call().headers.get('If-Match')).toBe('"7"')
  })

  it('returns the current revision when the save moved', async () => {
    api.mockResolvedValue(json(409, { outcome: 'conflict', revision: 8 }))

    expect(await open().deleteSave(saveId, 7)).toEqual({ outcome: 'conflict', revision: 8 })
  })

  it('counts a save already gone as deleted', async () => {
    api.mockResolvedValue(notFound())

    expect(await open().deleteSave(saveId, 7)).toEqual({ outcome: 'deleted' })
  })
})

describe('setActiveSave', () => {
  it('puts the pointer', async () => {
    api.mockResolvedValue(empty(204))

    await open().setActiveSave(saveId)

    expect(call()).toMatchObject({ path: '/v1/active-save', init: { method: 'PUT' } })
    expect(JSON.parse(call().init.body as string)).toEqual({ save_id: saveId })
  })
})

describe('isCurrent', () => {
  it.each([
    [304, true],
    [200, false],
    [404, false],
  ])('reads a %i as %s', async (status, current) => {
    api.mockResolvedValue(empty(status))

    expect(await open().isCurrent(saveId, 7)).toBe(current)
    expect(call()).toMatchObject({ path: `/v1/saves/${saveId}`, init: { method: 'HEAD' } })
    expect(call().headers.get('If-None-Match')).toBe('"7"')
  })

  it('reads a bodiless 426 as outdated', async () => {
    api.mockResolvedValue(empty(426))

    expect(await kindOf(open().isCurrent(saveId, 7))).toBe('outdated')
  })

  it('never retries: the next focus asks again', async () => {
    api.mockResolvedValue(empty(503))

    expect(await kindOf(open().isCurrent(saveId, 7))).toBe('unavailable')
    expect(api).toHaveBeenCalledTimes(1)
  })
})

describe('getSnapshot', () => {
  it('returns the record, or null with none', async () => {
    const club = newSave().clubs[0]
    const snapshot = snapshotFor(club, season(club.id, 2027))
    api.mockResolvedValueOnce(json(200, snapshot)).mockResolvedValueOnce(json(200, null))
    const store = open()

    expect(await store.getSnapshot(saveId)).toEqual(snapshot)
    expect(await store.getSnapshot(saveId)).toBeNull()
    expect(call().path).toBe(`/v1/saves/${saveId}/snapshot`)
  })

  it('has none for a save that is not there', async () => {
    api.mockResolvedValue(notFound())

    expect(await open().getSnapshot(saveId)).toBeNull()
  })
})

describe('checkCapacity', () => {
  it("asks with the UTF-8 length of the document's JSON", async () => {
    const document = newSave()
    document.save.name = 'Málaga ⚽'
    api.mockResolvedValue(empty(204))

    await open().checkCapacity(document)

    expect(call()).toMatchObject({ path: '/v1/capacity-check', init: { method: 'POST' } })
    expect(JSON.parse(call().init.body as string)).toEqual({
      bytes: Buffer.byteLength(JSON.stringify(document)),
    })
  })
})

describe('refusals', () => {
  it.each(['save_count', 'bytes'])('is full with the reason %s', async (reason) => {
    api.mockImplementation(async () => refusal(507, { kind: 'full', reason }))

    expect(await rejection(open().checkCapacity(newSave()))).toMatchObject({ kind: 'full', reason })
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('reads a body over the limit as full by bytes', async () => {
    api.mockResolvedValue(refusal(413, { kind: 'full' }))

    expect(await rejection(open().createSave(newSave(), id()))).toMatchObject({
      kind: 'full',
      reason: 'bytes',
    })
  })

  it('is full with no reason for one this build does not know', async () => {
    api.mockResolvedValue(refusal(507, { kind: 'full', reason: 'clubs' }))

    expect(await rejection(open().createSave(newSave(), id()))).toMatchObject({
      kind: 'full',
      reason: undefined,
    })
  })

  it('is outdated on a 426', async () => {
    api.mockResolvedValue(refusal(426, { kind: 'outdated' }))

    expect(await kindOf(open().listSaves())).toBe('outdated')
    expect(api).toHaveBeenCalledTimes(1)
    expect(outdated).toHaveBeenCalledOnce()
  })

  it('tells a save the account no longer has from one it can’t reach', async () => {
    api.mockResolvedValueOnce(notFound()).mockResolvedValue(empty(503))
    const store = open()

    expect(isGone(await rejection(store.loadSave(saveId)))).toBe(true)
    expect(isGone(await rejection(store.loadSave(saveId)))).toBe(false)
    expect(outdated).not.toHaveBeenCalled()
  })

  it('hands a rate limit straight back with what to say and how long to wait', async () => {
    api.mockResolvedValue(
      refusal(
        429,
        { kind: 'rate_limited', reason: 'read_bytes', scope: 'global' },
        { 'Retry-After': '3600' },
      ),
    )

    expect(await rejection(open().loadSave(saveId))).toMatchObject({
      kind: 'rate_limited',
      reason: 'read_bytes',
      scope: 'global',
      retryAfter: 3600,
    })
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('leaves the wait out when it cannot be read', async () => {
    api.mockResolvedValue(refusal(429, { kind: 'rate_limited' }))

    const error = await rejection(open().listSaves())

    expect(error).toMatchObject({ kind: 'rate_limited', retryAfter: undefined })
  })

  it('is unavailable on a 429 with no envelope, which is not one of our limits', async () => {
    api.mockImplementation(async () => new Response('Rate exceeded.', { status: 429 }))

    expect(await kindOf(open().listSaves())).toBe('unavailable')
  })

  it('is unauthenticated once the session is over, without asking again', async () => {
    api.mockRejectedValue(new SessionError('unauthenticated'))

    expect(await kindOf(open().listSaves())).toBe('unauthenticated')
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('is unavailable when the auth host is unreachable', async () => {
    api.mockRejectedValue(new SessionError('unreachable'))

    expect(await kindOf(open().listSaves())).toBe('unavailable')
  })
})

describe('retries', () => {
  it('resends the same batch after a lost answer, and returns what that gives', async () => {
    const edit = aBatch()
    api
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(refusal(503, { kind: 'unavailable' }))
      .mockResolvedValueOnce(json(200, applied(edit.batch_id)))

    const result = open().applyBatch(saveId, edit)
    await vi.runAllTimersAsync()

    expect(await result).toEqual(applied(edit.batch_id))
    expect(new Set(api.mock.calls.map(([, init]) => init!.body)).size).toBe(1)
  })

  it('waits longer each time, then gives up as unavailable', async () => {
    const at: number[] = []
    const start = Date.now()
    api.mockImplementation(async () => {
      at.push(Date.now() - start)
      return empty(502)
    })

    expect(await kindOf(open().listSaves())).toBe('unavailable')
    expect(at).toEqual([0, 500, 2500])
  })

  it('gives the first call of a page load 20 s an attempt, and later ones 10 s', async () => {
    const waits: number[] = []
    api.mockImplementation(async (path, init) => {
      const start = Date.now()
      init!.signal!.addEventListener('abort', () => waits.push(Date.now() - start))
      return hangs(path, init)
    })
    const store = open()

    expect(await kindOf(store.listSaves())).toBe('unavailable')
    expect(await kindOf(store.listSaves())).toBe('unavailable')

    // One automatic retry after a timeout (ADR 0025 §6), not two.
    expect(waits).toEqual([20_000, 20_000, 10_000, 10_000])
  })

  it('times out while the session is still waiting for a token', async () => {
    // The session's own wait does not watch the signal.
    api.mockImplementation(() => new Promise(() => {}))
    const start = Date.now()
    let took = 0
    const listed = open()
      .listSaves()
      .finally(() => (took = Date.now() - start))

    expect(await kindOf(listed)).toBe('unavailable')
    expect(took).toBe(40_500)
  })

  it('times out an answer whose body never arrives', async () => {
    api.mockImplementation(async (_path, init) => {
      const body = new ReadableStream({
        start(controller) {
          init!.signal!.addEventListener('abort', () => controller.error(new Error('aborted')))
        },
      })
      return new Response(body)
    })

    expect(await kindOf(open().listSaves())).toBe('unavailable')
    expect(api).toHaveBeenCalledTimes(2)
  })
})
