import { afterAll, beforeEach, describe, expect, it } from 'vite-plus/test'
import { readNeonConfig, readNeonUsage } from '@/sweep/neon-usage.ts'
import { startNeonStub, type NeonStub } from '../fixtures/neonStub.ts'

// ADR 0025 §5: the project's usage from Neon's control plane, as shares of
// Free's 100 CU-hours and 5 GB of transfer.
describe('readNeonUsage', () => {
  let stub: NeonStub
  const config = () => ({ apiUrl: stub.url, apiKey: 'neon-key', projectId: 'proj-1' })

  beforeEach(async () => {
    await stub?.close()
    stub = await startNeonStub()
  })
  afterAll(() => stub.close())

  it('reads the project with the key and answers both shares', async () => {
    stub.setUsage({ compute_time_seconds: 90 * 3600, data_transfer_bytes: 1_000_000_000 })

    expect(await readNeonUsage(config())).toEqual({ computeShare: 0.9, transferShare: 0.2 })
    expect(stub.calls).toEqual([{ path: '/projects/proj-1', authorization: 'Bearer neon-key' }])
  })

  it('answers undefined for a refused call', async () => {
    stub.setUsage(401)
    expect(await readNeonUsage(config())).toBeUndefined()
  })

  it('answers undefined for a project without the usage figures', async () => {
    stub.setUsage({ compute_time_seconds: '12' })
    expect(await readNeonUsage(config())).toBeUndefined()
  })

  it('answers undefined when Neon cannot be reached', async () => {
    expect(await readNeonUsage({ ...config(), apiUrl: 'http://127.0.0.1:1' })).toBeUndefined()
  })
})

describe('readNeonConfig', () => {
  it('needs the key and the project, and defaults the URL to Neon', () => {
    expect(readNeonConfig({ NEON_API_KEY: 'k', NEON_PROJECT_ID: 'p' })).toEqual({
      apiUrl: 'https://console.neon.tech/api/v2',
      apiKey: 'k',
      projectId: 'p',
    })
    expect(readNeonConfig({ NEON_API_KEY: 'k', NEON_PROJECT_ID: 'p', NEON_API_URL: 'u' })).toEqual({
      apiUrl: 'u',
      apiKey: 'k',
      projectId: 'p',
    })
    expect(readNeonConfig({ NEON_API_KEY: 'k' })).toBeUndefined()
    expect(readNeonConfig({ NEON_PROJECT_ID: 'p' })).toBeUndefined()
  })
})
