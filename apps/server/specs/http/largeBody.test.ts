import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { Hono } from 'hono'
import { largeBodySlots } from '@/http/largeBody.ts'
import { LARGE_BODY } from '@/limits.ts'

// The large-body slots on their own, in front of a handler the test holds open.
// The pipeline spec covers where they sit in the API group's stack.

const MiB = 1024 * 1024
const large = { 'Content-Length': String(LARGE_BODY.threshold + 1) }
const atThreshold = { 'Content-Length': String(LARGE_BODY.threshold) }

// A promise the test resolves, so a handler can hold its slot as long as needed.
const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

const harness = () => {
  const gates: ReturnType<typeof deferred>[] = []
  const entered = vi.fn()
  const app = new Hono()
  app.use('*', largeBodySlots())
  app.post('/hold', async (c) => {
    entered()
    const gate = deferred()
    gates.push(gate)
    await gate.promise
    return c.json({ ok: true })
  })
  app.post('/boom', () => {
    throw new Error('handler failed')
  })
  app.post('/now', (c) => c.json({ ok: true }))
  app.get('/read', (c) => c.json({ ok: true }))
  app.onError((_, c) => c.json({ error: true }, 500))

  const post = async (path: string, headers: Record<string, string>) =>
    app.request(path, { method: 'POST', headers, body: '{}' })
  const get = async (path: string, headers: Record<string, string>) =>
    app.request(path, { headers })

  // Fills every slot with a held request and waits until each handler runs.
  const fill = async () => {
    const held = Array.from({ length: LARGE_BODY.slots }, () => post('/hold', large))
    await vi.waitFor(() => expect(entered).toHaveBeenCalledTimes(LARGE_BODY.slots))
    return held
  }
  const releaseAll = () => gates.splice(0).forEach((gate) => gate.resolve())

  return { app, post, get, fill, releaseAll, entered }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('large-body slots', () => {
  it('holds the ADR figures: 3 slots, over 1 MiB, about 10 s', () => {
    expect(LARGE_BODY).toMatchObject({ slots: 3, threshold: MiB, waitMs: 10_000 })
  })

  it('lets a large body through at once while a slot is free', async () => {
    const res = await harness().post('/now', large)
    expect(res.status).toBe(200)
  })

  it('queues a large body while the slots are full and runs it when one frees', async () => {
    const h = harness()
    const held = await h.fill()

    const queued = h.post('/hold', large)
    await vi.advanceTimersByTimeAsync(LARGE_BODY.waitMs / 2)
    expect(h.entered).toHaveBeenCalledTimes(LARGE_BODY.slots)

    h.releaseAll()
    await vi.waitFor(() => expect(h.entered).toHaveBeenCalledTimes(LARGE_BODY.slots + 1))
    h.releaseAll()
    expect((await queued).status).toBe(200)
    for (const res of await Promise.all(held)) expect(res.status).toBe(200)
  })

  it('answers 503 unavailable with Retry-After when no slot frees in time', async () => {
    const h = harness()
    const held = await h.fill()

    const queued = h.post('/hold', large)
    await vi.advanceTimersByTimeAsync(LARGE_BODY.waitMs)
    const res = await queued

    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe(String(LARGE_BODY.retryAfterSeconds))
    expect(await res.json()).toEqual({
      error: { kind: 'unavailable', message: expect.any(String) },
    })
    expect(h.entered).toHaveBeenCalledTimes(LARGE_BODY.slots)

    // The timed-out request held no slot: once the others finish, all 3 are free.
    h.releaseAll()
    await Promise.all(held)
    const again = await h.fill()
    h.releaseAll()
    await Promise.all(again)
  })

  it('serves waiting requests in arrival order', async () => {
    const h = harness()
    const order: string[] = []
    const held = await h.fill()

    const first = h.post('/now', large).then(() => order.push('first'))
    const second = h.post('/now', large).then(() => order.push('second'))
    h.releaseAll()
    await Promise.all([first, second, ...held])
    expect(order).toEqual(['first', 'second'])
  })

  it('frees the slot when the handler throws', async () => {
    const h = harness()
    for (let i = 0; i < LARGE_BODY.slots + 1; i++) {
      expect((await h.post('/boom', large)).status).toBe(500)
    }
    const held = await h.fill()
    h.releaseAll()
    for (const res of await Promise.all(held)) expect(res.status).toBe(200)
  })

  it('never makes a small request wait while the slots are full', async () => {
    const h = harness()
    const held = await h.fill()

    expect((await h.post('/now', atThreshold)).status).toBe(200)
    expect((await h.post('/now', { 'Content-Length': '2' })).status).toBe(200)

    h.releaseAll()
    await Promise.all(held)
  })

  it('never makes a request without a body wait', async () => {
    const h = harness()
    const held = await h.fill()

    expect((await h.get('/read', large)).status).toBe(200)

    h.releaseAll()
    await Promise.all(held)
  })

  // The body limit in front has already buffered a body sent without a
  // length, so holding it back would make it wait and save nothing.
  it('never makes a body without a declared length wait', async () => {
    const h = harness()
    const held = await h.fill()

    expect((await h.post('/now', {})).status).toBe(200)
    expect((await h.post('/now', { ...large, 'Transfer-Encoding': 'chunked' })).status).toBe(200)

    h.releaseAll()
    await Promise.all(held)
  })
})
