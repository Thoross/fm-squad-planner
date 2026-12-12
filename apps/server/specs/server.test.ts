import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createLogger } from '@/logger/index.ts'
import { BootError, readPort, startServer, type RunningServer } from '@/server.ts'

// APP_DATABASE_URL is the app role, which passes the startup assertion.
// TEST_DATABASE_URL is a superuser, which must not.
const appUrl = process.env.APP_DATABASE_URL
const adminUrl = process.env.TEST_DATABASE_URL

function capture() {
  const lines: Record<string, unknown>[] = []
  const log = createLogger((line) => lines.push(JSON.parse(line) as Record<string, unknown>))
  return { lines, log }
}

const pipelineEnv = {
  ORIGIN_SECRET: 'secret',
  ALLOWED_ORIGINS: 'https://example.test',
  AUTH_ISSUER: 'https://issuer.example.test',
  AUTH_AUDIENCE: 'https://api.example.test',
  AUTH_JWKS_URL: 'https://issuer.example.test/.well-known/jwks.json',
  KINDE_URL: 'https://fmsp.kinde.example.test',
  KINDE_CLIENT_ID: 'client-id',
  KINDE_CLIENT_SECRET: 'client-secret',
}

describe('startServer', () => {
  let running: RunningServer | undefined

  afterEach(async () => {
    await running?.close()
    running = undefined
    vi.restoreAllMocks()
  })

  it('refuses to boot without DATABASE_URL', async () => {
    const { lines, log } = capture()

    await expect(startServer({}, log)).rejects.toThrow(BootError)
    expect(lines).toEqual([
      expect.objectContaining({ severity: 'ERROR', message: 'DATABASE_URL is not set' }),
    ])
  })

  it.skipIf(!adminUrl)('refuses to boot under a role that bypasses RLS', async () => {
    const { lines, log } = capture()
    const detail = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      startServer({ ...pipelineEnv, DATABASE_URL: adminUrl, PORT: '0' }, log),
    ).rejects.toThrow(new BootError('startup assertion failed'))
    expect(lines.at(-1)).toMatchObject({ severity: 'ERROR', kind: 'role' })
    expect(String(detail.mock.calls[0]?.[0])).toMatch(/unsafe database role/)
  })

  it.skipIf(!appUrl)('names each missing pipeline value, then serves', async () => {
    const { lines, log } = capture()

    running = await startServer({ DATABASE_URL: appUrl, PORT: '0' }, log)

    expect(lines.filter((line) => line.severity === 'WARNING').map((line) => line.message)).toEqual(
      [
        'ORIGIN_SECRET is not set; requests fail closed',
        'ALLOWED_ORIGINS is not set; requests fail closed',
        'AUTH_ISSUER is not set; requests fail closed',
        'AUTH_AUDIENCE is not set; requests fail closed',
        'AUTH_JWKS_URL is not set; requests fail closed',
        'KINDE_URL is not set; identity deletes are left to the sweep',
        'KINDE_CLIENT_ID is not set; identity deletes are left to the sweep',
        'KINDE_CLIENT_SECRET is not set; identity deletes are left to the sweep',
      ],
    )
    const res = await fetch(`http://127.0.0.1:${running.port}/healthz`)
    expect(res.status).toBe(200)
  })

  it.skipIf(!appUrl)('names an unreadable limit variable, then serves on the default', async () => {
    const { lines, log } = capture()

    running = await startServer(
      { ...pipelineEnv, NEW_ACCOUNTS_PER_DAY: 'lots', DATABASE_URL: appUrl, PORT: '0' },
      log,
    )

    expect(lines.filter((line) => line.severity === 'WARNING')).toEqual([
      expect.objectContaining({
        kind: 'config',
        message: 'NEW_ACCOUNTS_PER_DAY is not a positive integer; using the default',
      }),
    ])
  })

  it.skipIf(!appUrl)('logs the port it listens on and stops on close', async () => {
    const { lines, log } = capture()

    running = await startServer({ ...pipelineEnv, DATABASE_URL: appUrl, PORT: '0' }, log)

    expect(lines.at(-1)).toEqual(
      expect.objectContaining({ message: 'server started', port: running.port }),
    )
    expect(lines.some((line) => line.severity === 'WARNING')).toBe(false)

    const { port } = running
    await running.close()
    running = undefined
    await expect(fetch(`http://127.0.0.1:${port}/healthz`)).rejects.toThrow()
  })
})

describe('readPort', () => {
  it('uses PORT when Cloud Run sets it, and 8080 otherwise', () => {
    expect(readPort({ PORT: '3000' })).toBe(3000)
    expect(readPort({})).toBe(8080)
  })
})
