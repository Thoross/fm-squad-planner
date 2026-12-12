import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

describe('the sweep placeholder', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('logs that there is nothing to sweep, and nothing else', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await import('@/sweep.ts')

    const lines = write.mock.calls.map(
      ([chunk]) => JSON.parse(String(chunk)) as Record<string, unknown>,
    )
    expect(lines).toEqual([
      expect.objectContaining({ severity: 'INFO', message: 'sweep placeholder: nothing to sweep' }),
    ])
  })
})
