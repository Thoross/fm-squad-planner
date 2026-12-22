// A local stand-in for Kinde's Management API: the client-credentials token
// mint and every /api/v1 call, each able to succeed, fail or hang on demand.
// It records what it was sent, so a spec can assert on the call itself. The
// password-change handler and the sweep use it as the deletion does.

import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

// `garbage` answers 200 with a body that is not what Kinde sends, and `refuse`
// a 400 that is not about a missing user.
export type StubMode = 'ok' | 'fail' | 'hang' | 'garbage' | 'refuse'

export interface StubRequest {
  method: string
  path: string
  query: Record<string, string>
  authorization: string | undefined
  contentType: string | undefined
  body: string
}

export interface KindeStub {
  // The base URL, standing in for https://<subdomain>.kinde.com.
  readonly url: string
  readonly clientId: string
  readonly clientSecret: string
  // Every /api/v1 call, in arrival order. Token mints are counted, not listed.
  readonly calls: StubRequest[]
  readonly mints: StubRequest[]
  setApi(mode: StubMode): void
  setToken(mode: StubMode): void
  // The `expires_in` the next mint answers with, in seconds.
  setExpiresIn(seconds: number): void
  // Runs before an /api/v1 call is answered, so a spec can look at the
  // database at the moment Kinde is called. A mode it returns answers that
  // call in place of setApi's.
  onCall(hook: (call: StubRequest) => Promise<StubMode | void>): void
  // The user ids Kinde holds. GET /api/v1/users reads them once per walk and
  // pages them LIST_PAGE_SIZE at a time, whatever page_size asks, so paging is
  // exercised; an empty page is null, as Kinde sends it. GET /api/v1/user answers
  // 200 for one of them and Kinde's 400 USER_INVALID otherwise.
  setUsers(source: () => Promise<string[]>): void
  close(): Promise<void>
}

const readBody = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

export const LIST_PAGE_SIZE = 2

export async function startKindeStub(): Promise<KindeStub> {
  const clientId = 'stub-client-id'
  const clientSecret = 'stub-client-secret'
  const calls: StubRequest[] = []
  const mints: StubRequest[] = []
  let apiMode: StubMode = 'ok'
  let tokenMode: StubMode = 'ok'
  let expiresIn = 86_400
  let hook: ((call: StubRequest) => Promise<StubMode | void>) | undefined
  let users: () => Promise<string[]> = async () => []
  let listing: string[] = []
  let tokens = 0
  const hanging = new Set<() => void>()

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url!, 'http://stub')
      const request: StubRequest = {
        method: req.method!,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        authorization: req.headers.authorization,
        contentType: req.headers['content-type'],
        body: await readBody(req),
      }
      const answer = (mode: StubMode, ok: () => void) => {
        if (mode === 'hang') {
          hanging.add(() => res.destroy())
          return
        }
        if (mode === 'fail') {
          res.writeHead(500).end()
          return
        }
        if (mode === 'garbage') {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}')
          return
        }
        if (mode === 'refuse') {
          res
            .writeHead(400, { 'Content-Type': 'application/json' })
            .end('{"errors":[{"code":"OTHER","message":"Other"}]}')
          return
        }
        ok()
      }

      if (request.method === 'POST' && request.path === '/oauth2/token') {
        mints.push(request)
        answer(tokenMode, () => {
          tokens += 1
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(
            JSON.stringify({
              access_token: `stub-token-${tokens}`,
              expires_in: expiresIn,
              token_type: 'bearer',
            }),
          )
        })
        return
      }
      if (request.path.startsWith('/api/v1/')) {
        calls.push(request)
        const mode = (await hook?.(request)) ?? apiMode
        if (request.method === 'GET' && request.path === '/api/v1/user') {
          const held = (await users()).includes(request.query.id!)
          answer(mode, () => {
            res
              .writeHead(held ? 200 : 400, { 'Content-Type': 'application/json' })
              .end(held ? '{}' : '{"errors":[{"code":"USER_INVALID","message":"User invalid"}]}')
          })
          return
        }
        if (request.method === 'GET' && request.path === '/api/v1/users') {
          // One read per walk, as a cursor would page a stable list.
          if (request.query.next_token === undefined) listing = await users()
          const all = listing
          const from = Number(request.query.next_token ?? 0)
          const page = all.slice(from, from + LIST_PAGE_SIZE)
          const next = from + LIST_PAGE_SIZE < all.length ? String(from + LIST_PAGE_SIZE) : null
          answer(mode, () => {
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(
              JSON.stringify({
                code: 'OK',
                users:
                  page.length === 0
                    ? null
                    : page.map((id) => ({ id, email: `${id}@example.test` })),
                next_token: next,
              }),
            )
          })
          return
        }
        answer(mode, () => {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"code":"OK"}')
        })
        return
      }
      res.writeHead(404).end()
    })()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    clientId,
    clientSecret,
    calls,
    mints,
    setApi(mode) {
      apiMode = mode
    },
    setToken(mode) {
      tokenMode = mode
    },
    setExpiresIn(seconds) {
      expiresIn = seconds
    },
    onCall(next) {
      hook = next
    },
    setUsers(source) {
      users = source
    },
    close: () => {
      for (const drop of hanging) drop()
      return new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

// The app's Kinde config for a stub, with a short timeout so a hang is quick.
export const stubConfig = (stub: KindeStub, timeoutMs = 200) => ({
  url: stub.url,
  clientId: stub.clientId,
  clientSecret: stub.clientSecret,
  timeoutMs,
})
