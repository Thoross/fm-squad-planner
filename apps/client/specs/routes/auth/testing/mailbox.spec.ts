import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { codeIn, openMailbox } from './mailbox.ts'

const mail = { subject: 'Your code', text: null, html: null }

describe('codeIn', () => {
  it('reads the text, or the subject', () => {
    expect(codeIn({ ...mail, text: 'Use 012345 to sign in.' })).toBe('012345')
    expect(codeIn({ ...mail, subject: '654321 is your code' })).toBe('654321')
  })

  it('reads HTML with no text, past its colours and attributes', () => {
    const html =
      '<style>p { color: #111111 }</style><p data-id="222222" style="color:#333333">Code: <b>444444</b></p>'
    expect(codeIn({ ...mail, html })).toBe('444444')
  })

  it('finds none in other mail', () => {
    expect(codeIn({ ...mail, text: 'Order 12345678, #123456' })).toBeNull()
  })
})

describe('nextCode', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const list = () => Response.json({ data: [{ id: 'a' }] })

  it('asks again after a 5xx, a 429 or a dropped connection', async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('down', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(list())
      // The mail itself: it must not count as read yet.
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(list())
      .mockResolvedValueOnce(Response.json({ ...mail, text: '012345' }))
    vi.stubGlobal('fetch', fetchStub)

    const code = openMailbox('a@b.test', 'key').nextCode()
    await vi.advanceTimersByTimeAsync(9_000)
    await expect(code).resolves.toBe('012345')
  })

  it('gives up at once on a bad key', async () => {
    vi.stubGlobal('fetch', async () => new Response('bad key', { status: 401 }))
    await expect(openMailbox('a@b.test', 'key').nextCode()).rejects.toThrow('401: bad key')
  })

  it('names the last error when time runs out', async () => {
    vi.stubGlobal('fetch', async () => new Response('down', { status: 503 }))
    const code = expect(openMailbox('a@b.test', 'key').nextCode()).rejects.toThrow('503: down')
    await vi.advanceTimersByTimeAsync(90_000)
    await code
  })
})
