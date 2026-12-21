import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { describe, expect, it } from 'vite-plus/test'
import { startKindeStub } from './fixtures/kindeStub.ts'
import { startNeonStub } from './fixtures/neonStub.ts'

// The entrypoint itself, as the job's `node dist/sweep.js` runs it: its exit
// code is how Cloud Run counts an execution as failed (ADR 0026 §6).
const entry = fileURLToPath(new URL('../src/sweep.ts', import.meta.url))
const vpx = fileURLToPath(new URL('../../../node_modules/.bin/vpx', import.meta.url))
const ownerUrl = process.env.TEST_DATABASE_URL
const sweeperUrl = process.env.SWEEPER_DATABASE_URL

// Async, so the stubs in this process can answer the child.
const run = async (env: NodeJS.ProcessEnv) => {
  const child = spawn(vpx, [entry], { env: { PATH: process.env.PATH, ...env } })
  let stdout = ''
  child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
  const [status] = (await once(child, 'exit')) as [number | null]
  return { status, stdout }
}

describe('the sweep entrypoint', () => {
  it('exits non-zero when the sweep fails', async () => {
    const result = await run({})
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('DATABASE_URL is not set')
  })

  it.skipIf(!sweeperUrl || !ownerUrl)(
    'exits zero when the sweep succeeds, as sweeper, against the Kinde and Neon stubs',
    async () => {
      const owner = new pg.Client({ connectionString: ownerUrl })
      await owner.connect()
      const kinde = await startKindeStub()
      const neon = await startNeonStub()
      try {
        // Kinde holds every subject, and other specs' outbox rows are left alone.
        kinde.setUsers(async () =>
          (
            await owner.query<{ subject: string }>(
              'select subject from users union select subject from pending_identity_deletions',
            )
          ).rows.map((row) => row.subject),
        )
        kinde.onCall(async (call) => (call.method === 'DELETE' ? 'fail' : undefined))

        const result = await run({
          DATABASE_URL: sweeperUrl,
          KINDE_URL: kinde.url,
          SWEEP_KINDE_CLIENT_ID: kinde.clientId,
          KINDE_CLIENT_SECRET: kinde.clientSecret,
          NEON_API_URL: neon.url,
          NEON_API_KEY: 'neon-key',
          NEON_PROJECT_ID: 'proj-1',
        })

        expect(result.status).toBe(0)
        expect(result.stdout).toContain('"message":"neon_usage"')
        expect(kinde.mints).toHaveLength(1)
      } finally {
        await owner.end()
        await kinde.close()
        await neon.close()
      }
    },
    30_000,
  )
})
