import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { deleteAccount, startPasswordChange } from '#lib/account/api.ts'
import { session } from '#lib/auth/session.svelte.ts'
import { SessionError } from '#lib/auth/token-source.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'

const answer = (status: number, body?: object) =>
  body ? Response.json(body, { status }) : new Response(null, { status })
const send = vi.fn<typeof session.fetch>()
/** As `session.fetch` does once it has a token. */
const answering = (status: number, body?: object) =>
  send.mockImplementation(async (_path, _init, options) => {
    options?.onsend?.()
    return answer(status, body)
  })

beforeEach(() => {
  vi.spyOn(session, 'fetch').mockImplementation(send)
})
afterEach(() => {
  send.mockReset()
  vi.restoreAllMocks()
})

/** The 20 s pass at once. */
const timeOut = () => {
  const giveUp = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(giveUp.signal)
  return () => giveUp.abort(new DOMException('timed out', 'TimeoutError'))
}

const limited = (reason: string) => ({
  error: { kind: 'rate_limited', reason, scope: 'account', message: 'slow down' },
})

it.each([
  ['a password change', startPasswordChange, 'failed'],
  ['a delete', deleteAccount, 'refused'],
])('says the app is out of date when the API won’t take %s from it', async (_, ask, outcome) => {
  answering(426, { error: { kind: 'outdated', message: 'client wire version is too old' } })
  onTestFinished(() => void (activeSave.status = 'booting'))

  expect(await ask()).toBe(outcome)
  expect(activeSave.status).toBe('outdated')
})

describe('starting a password change', () => {
  it('posts to the API with the wire version', async () => {
    answering(204)
    expect(await startPasswordChange()).toBe('started')

    const [path, init] = send.mock.calls[0]
    expect(path).toBe('/v1/account/password-change')
    expect(init!.method).toBe('POST')
    expect(new Headers(init!.headers).get('FMSP-Wire')).toBe('5')
  })

  it.each([
    ['its own limit', 429, limited('password_change'), 'limited'],
    ['another limit', 429, limited('requests'), 'failed'],
    ['a 503', 503, undefined, 'failed'],
  ])('says how %s went', async (_, status, body, outcome) => {
    answering(status, body)
    expect(await startPasswordChange()).toBe(outcome)
  })

  it('leaves an ended session to its own dialog', async () => {
    send.mockRejectedValue(new SessionError('unauthenticated'))
    expect(await startPasswordChange()).toBe('expired')
  })

  it('gives up after a time, even waiting on a token', async () => {
    const pass = timeOut()
    send.mockReturnValue(new Promise(() => {}))
    const change = startPasswordChange()
    pass()
    expect(await change).toBe('failed')
  })
})

describe('deleting the account', () => {
  it('sends the fixed words', async () => {
    answering(204)
    expect(await deleteAccount()).toBe('deleted')

    const [path, init] = send.mock.calls[0]
    expect(path).toBe('/v1/account')
    expect(init).toMatchObject({ method: 'DELETE', body: '{"confirm":"delete-account"}' })
  })

  it.each([
    ['a 503', 503, 'unconfirmed'],
    ['a refusal', 422, 'refused'],
    ['a limit', 429, 'refused'],
  ])('says how %s went', async (_, status, outcome) => {
    answering(status)
    expect(await deleteAccount()).toBe(outcome)
  })

  it('leaves an ended session to its own dialog', async () => {
    send.mockRejectedValue(new SessionError('unauthenticated'))
    expect(await deleteAccount()).toBe('expired')
  })

  it('knows a request that went out from one that never did', async () => {
    send.mockImplementation(async (_path, _init, options) => {
      options!.onsend!()
      throw new TypeError('offline')
    })
    expect(await deleteAccount()).toBe('unconfirmed')

    send.mockRejectedValue(new SessionError('unreachable'))
    expect(await deleteAccount()).toBe('unsent')
  })

  it('knows a 401 for a no, when no new token can be had to ask again', async () => {
    send.mockImplementation(async (_path, _init, options) => {
      options!.onsend!()
      options!.onrefused!()
      throw new SessionError('unreachable')
    })
    expect(await deleteAccount()).toBe('unsent')
  })

  it('gives up after a time, sent or not', async () => {
    const pass = timeOut()
    send.mockImplementation((_path, _init, options) => {
      options!.onsend!()
      return new Promise(() => {})
    })
    const deleting = deleteAccount()
    pass()
    expect(await deleting).toBe('unconfirmed')
  })
})
