import { describe, it, expect, vi } from 'vitest'
import { createApp } from '@/app.ts'
import { createLogger } from '@/logger/index.ts'

const { createDb } = vi.hoisted(() => ({ createDb: vi.fn() }))
vi.mock('@/db/client.ts', () => ({ createDb }))

describe('app', () => {
  it('answers GET /healthz with 200 and builds no database client', async () => {
    const app = createApp(createLogger(() => {}))

    const res = await app.request('/healthz')

    expect(res.status).toBe(200)
    expect(createDb).not.toHaveBeenCalled()
  })

  it('answers GET / with its greeting', async () => {
    const app = createApp(createLogger(() => {}))

    const res = await app.request('/')

    expect(res.status).toBe(200)
    expect(await res.text()).toBe('Hello Hono!')
  })

  it('logs each request through the injected logger', async () => {
    const lines: string[] = []
    const app = createApp(createLogger((line) => lines.push(line)))

    await app.request('/healthz')

    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
      severity: 'INFO',
      message: 'request',
      method: 'GET',
      path: '/healthz',
      status: 200,
    })
  })
})
