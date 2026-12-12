import { describe, it, expect, vi } from 'vite-plus/test'
import { createApp } from '@/app.ts'
import { createLogger } from '@/logger/index.ts'
import type { Db } from '@/db/client.ts'
import { defaultConfig as config } from '../fixtures/defaultConfig.ts'

// The app needs a database handle for /v1/wake. These tests never query it.
const db = {
  withUser: vi.fn(),
  withAnonymous: vi.fn(),
  resolveUser: vi.fn(),
  close: vi.fn(),
} as unknown as Db

const { createDb } = vi.hoisted(() => ({ createDb: vi.fn() }))
vi.mock('@/db/client.ts', () => ({ createDb }))

describe('app', () => {
  it('answers GET /healthz with 200 and builds no database client', async () => {
    const app = createApp(
      db,
      config,
      createLogger(() => {}),
    )

    const res = await app.request('/healthz')

    expect(res.status).toBe(200)
    expect(createDb).not.toHaveBeenCalled()
  })

  it('does not log /healthz, which runs with an empty middleware stack', async () => {
    const lines: string[] = []
    const app = createApp(
      db,
      config,
      createLogger((line) => lines.push(line)),
    )

    await app.request('/healthz')

    expect(lines).toHaveLength(0)
  })

  it('logs each other request through the injected logger', async () => {
    const lines: string[] = []
    const app = createApp(
      db,
      config,
      createLogger((line) => lines.push(line)),
    )

    await app.request('/no-such-route')

    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
      severity: 'INFO',
      message: 'request',
      method: 'GET',
      path: '/no-such-route',
      status: 404,
    })
  })
})
