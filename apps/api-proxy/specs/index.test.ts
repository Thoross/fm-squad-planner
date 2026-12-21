import { afterEach, describe, expect, test, vi } from 'vite-plus/test'
import worker from '../src/index.ts'

const env = { UPSTREAM: 'https://api-staging-1.us-west1.run.app', ORIGIN_SECRET: 'the-secret' }

function proxy(request: Request, answer = new Response('ok')) {
  const upstream = vi.fn<typeof fetch>().mockResolvedValue(answer)
  vi.stubGlobal('fetch', upstream)
  const response = worker.fetch(request, env)
  return { response, sent: () => upstream.mock.calls[0]! }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the API proxy', () => {
  test('sends the request to the upstream, keeping the path and query', async () => {
    const { response, sent } = proxy(
      new Request('https://api.staging.fmsquad.app/v1/saves/abc?x=1&y=2'),
    )
    await response
    expect((sent()[0] as URL).href).toBe(
      'https://api-staging-1.us-west1.run.app/v1/saves/abc?x=1&y=2',
    )
  })

  test('keeps the method, the other headers and the body', async () => {
    const { response, sent } = proxy(
      new Request('https://api.staging.fmsquad.app/v1/batches', {
        method: 'POST',
        headers: { Authorization: 'Bearer t', 'If-Match': '"3"' },
        body: '{"ops":[]}',
      }),
    )
    await response
    const [, init] = sent()
    expect(init?.method).toBe('POST')
    const headers = new Headers(init?.headers)
    expect(headers.get('Authorization')).toBe('Bearer t')
    expect(headers.get('If-Match')).toBe('"3"')
    expect(await new Response(init?.body).text()).toBe('{"ops":[]}')
  })

  test('sets X-Origin-Auth to its secret', async () => {
    const { response, sent } = proxy(new Request('https://api.staging.fmsquad.app/v1/wake'))
    await response
    expect(new Headers(sent()[1]?.headers).get('X-Origin-Auth')).toBe('the-secret')
  })

  test('replaces an X-Origin-Auth the browser sent', async () => {
    const { response, sent } = proxy(
      new Request('https://api.staging.fmsquad.app/v1/wake', {
        headers: { 'X-Origin-Auth': 'forged' },
      }),
    )
    await response
    expect(new Headers(sent()[1]?.headers).get('X-Origin-Auth')).toBe('the-secret')
  })

  test('sets X-Forwarded-Host to the host the browser asked for', async () => {
    const { response, sent } = proxy(
      new Request('https://api.staging.fmsquad.app/v1/wake', {
        headers: { 'X-Forwarded-Host': 'evil.example' },
      }),
    )
    await response
    expect(new Headers(sent()[1]?.headers).get('X-Forwarded-Host')).toBe('api.staging.fmsquad.app')
  })

  test('does not follow a redirect, and passes it back unchanged', async () => {
    const redirect = new Response(null, {
      status: 302,
      headers: { Location: 'https://elsewhere.example/', 'Set-Cookie': 'a=b' },
    })
    const { response, sent } = proxy(new Request('https://api.fmsquad.app/v1/wake'), redirect)
    expect(await response).toBe(redirect)
    expect(sent()[1]?.redirect).toBe('manual')
  })

  test('streams the status, body and headers back unchanged', async () => {
    const answer = new Response('{"kind":"rate_limited"}', {
      status: 429,
      headers: { 'Retry-After': '30', 'Access-Control-Allow-Origin': 'https://fmsquad.app' },
    })
    const { response } = proxy(new Request('https://api.fmsquad.app/v1/saves'), answer)
    expect(await response).toBe(answer)
  })
})
