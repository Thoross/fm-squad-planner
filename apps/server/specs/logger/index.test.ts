import { Hono } from 'hono'
import { afterEach, describe, it, expect, vi } from 'vite-plus/test'
import { createLogger, requestLogger, type LogFields } from '@/logger/index.ts'

const FIXED_TIME = new Date('2026-11-14T12:00:00Z')

function capture() {
  const lines: string[] = []
  const log = createLogger(
    (line) => lines.push(line),
    () => FIXED_TIME,
  )
  const parsed = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>)
  return { lines, log, parsed }
}

describe('logger', () => {
  it('writes one JSON object per line with severity, time and message', () => {
    const { lines, log, parsed } = capture()

    log.info('server started', { port: 3000 })

    expect(lines).toHaveLength(1)
    expect(parsed()[0]).toEqual({
      time: '2026-11-14T12:00:00.000Z',
      severity: 'INFO',
      message: 'server started',
      port: 3000,
    })
  })

  it('keeps only allowlisted fields, even when a caller passes others', () => {
    const { log, parsed } = capture()
    const smuggled = {
      user_id: 'user-uuid-1',
      kind: 'conflict',
      email: 'player@example.com',
      sub: 'kinde|abc123',
      body: '{"name":"Jamie Player"}',
    } as unknown as LogFields

    log.error('save failed', smuggled)

    expect(parsed()[0]).toEqual({
      time: '2026-11-14T12:00:00.000Z',
      severity: 'ERROR',
      message: 'save failed',
      user_id: 'user-uuid-1',
      kind: 'conflict',
    })
  })

  it('drops non-primitive values for allowlisted fields', () => {
    const { log, parsed } = capture()

    log.info('request', {
      path: { email: 'player@example.com' },
    } as unknown as LogFields)

    expect(parsed()[0]).not.toHaveProperty('path')
    expect(parsed()[0]).not.toHaveProperty('email')
  })
})

describe('logger severities', () => {
  it('writes each severity under its Cloud Logging name', () => {
    const { log, parsed } = capture()

    log.debug('d')
    log.info('i')
    log.warning('w')
    log.error('e')

    expect(parsed().map((entry) => [entry.severity, entry.message])).toEqual([
      ['DEBUG', 'd'],
      ['INFO', 'i'],
      ['WARNING', 'w'],
      ['ERROR', 'e'],
    ])
  })
})

describe('the default writer', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('writes one line to stdout per entry', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    createLogger().info('to stdout')

    expect(write).toHaveBeenCalledOnce()
    const [chunk] = write.mock.calls[0]!
    expect(String(chunk)).toMatch(/^\{.*"message":"to stdout".*\}\n$/)
  })
})

describe('requestLogger', () => {
  it('logs method, path and status, never the query string or body', async () => {
    const { lines, log } = capture()
    const app = new Hono()
    app.use(requestLogger(log))
    app.post('/v1/save', (c) => c.json({ ok: true }, 201))

    const res = await app.request('/v1/save?email=player%40example.com&sub=kinde%7Cabc123', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'player@example.com',
        name: 'Jamie Player',
        sub: 'kinde|abc123',
      }),
    })

    expect(res.status).toBe(201)
    expect(lines).toHaveLength(1)

    const text = lines.join('\n')
    for (const leaked of [
      'player@example.com',
      'player%40example.com',
      'Jamie Player',
      'kinde|abc123',
      'kinde%7Cabc123',
    ]) {
      expect(text).not.toContain(leaked)
    }

    const entry = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>
    expect(entry).toMatchObject({
      severity: 'INFO',
      message: 'request',
      method: 'POST',
      path: '/v1/save',
      status: 201,
    })
    expect(typeof entry.duration_ms).toBe('number')
  })
})
