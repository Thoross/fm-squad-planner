import { testClient } from 'hono/testing'
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vite-plus/test'
import probe from '@/services/probe/index.ts'

const { createDb } = vi.hoisted(() => ({ createDb: vi.fn() }))
vi.mock('@/db/client.ts', () => ({ createDb }))

describe('probe', () => {
  const client = testClient(probe)

  beforeAll(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-11T19:00:00Z'))
  })

  afterAll(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    createDb.mockClear()
  })

  describe('healthz', () => {
    it('returns a 200 with a date in the json response', async () => {
      const res = await client.healthz.$get()

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({
        date: '2026-11-11T19:00:00.000Z',
      })
    })

    it('returns a 200 without constructing a database client', async () => {
      const res = await client.healthz.$get()

      expect(res.status).toBe(200)
      expect(createDb).not.toHaveBeenCalled()
    })
  })
})
