import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

// A local stand-in for Neon's control plane: GET /projects/{id} answering the
// period's usage, or failing on demand. It records each call's path and key.

export interface NeonStub {
  readonly url: string
  readonly calls: { path: string; authorization: string | undefined }[]
  // The project's usage figures, or a status to fail with.
  setUsage(usage: { compute_time_seconds?: unknown; data_transfer_bytes?: unknown } | number): void
  close(): Promise<void>
}

export async function startNeonStub(): Promise<NeonStub> {
  const calls: NeonStub['calls'] = []
  let usage: Parameters<NeonStub['setUsage']>[0] = {
    compute_time_seconds: 0,
    data_transfer_bytes: 0,
  }
  const server: Server = createServer((req, res) => {
    calls.push({ path: req.url!, authorization: req.headers.authorization })
    if (typeof usage === 'number') {
      res.writeHead(usage).end()
      return
    }
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ project: { id: 'stub-project', ...usage } }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    setUsage(next) {
      usage = next
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
