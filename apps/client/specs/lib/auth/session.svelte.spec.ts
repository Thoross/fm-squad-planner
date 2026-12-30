// The session's policy (ADR 0025, server ADR 0015 §4) over a scripted token
// source and API.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { environmentFor } from '#lib/auth/environment.ts'
import { Session, type SessionOptions } from '#lib/auth/session.svelte.ts'
import { SessionError, type Restored, type TokenSource } from '#lib/auth/token-source.ts'

const HINT = 'fmsp.signed-in'
const API = 'https://api.staging.fmsquad.app'
const environment = environmentFor('staging.fmsquad.app')
const sam = { userId: 'kp_sam', email: 'sam@example.com' }

const api = vi.fn<typeof fetch>()
const source = {
  restore: vi.fn<TokenSource['restore']>(),
  token: vi.fn<TokenSource['token']>(),
  redirectToSignIn: vi.fn<TokenSource['redirectToSignIn']>(),
  redirectToSignUp: vi.fn<TokenSource['redirectToSignUp']>(),
  redirectToSignOut: vi.fn<TokenSource['redirectToSignOut']>(),
}
const open = vi.fn(async (): Promise<TokenSource> => source)

const restored = (over: Partial<Restored> = {}): Restored => ({
  identity: sam,
  appState: {},
  ...over,
})
const answer = (status: number) => new Response(null, { status })
const calls = () => api.mock.calls.filter(([url]) => !String(url).endsWith('/v1/wake'))
const wakes = () => api.mock.calls.filter(([url]) => String(url).endsWith('/v1/wake'))
const bearer = (call: Parameters<typeof fetch>) =>
  new Headers(call[1]?.headers).get('Authorization')

const make = (options: SessionOptions = {}) =>
  new Session({ environment, open, pathname: '/', ...options })

async function signedIn(): Promise<Session> {
  localStorage.setItem(HINT, '1')
  const session = make()
  await session.start()
  expect(session.status.kind).toBe('signed-in')
  return session
}

beforeEach(() => {
  localStorage.removeItem(HINT)
  vi.stubGlobal('fetch', api)
  api.mockReset().mockImplementation(async () => answer(204))
  open.mockClear()
  source.restore.mockReset().mockResolvedValue(restored())
  source.token
    .mockReset()
    .mockImplementation(async ({ force }) => (force ? 'new-token' : 'held-token'))
  source.redirectToSignIn.mockReset().mockResolvedValue()
  source.redirectToSignUp.mockReset().mockResolvedValue()
  source.redirectToSignOut.mockReset().mockResolvedValue()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.removeItem(HINT)
})

describe('the boot restore', () => {
  it('is unavailable on a host with no API, and asks nobody', async () => {
    localStorage.setItem(HINT, '1')
    const session = make({ environment: null })

    expect(await session.start()).toBeNull()
    expect(session.status).toEqual({ kind: 'unavailable' })
    expect(open).not.toHaveBeenCalled()
    expect(api).not.toHaveBeenCalled()
  })

  it('is signed out at once without the hint, and asks nobody', async () => {
    const session = make()

    expect(session.status).toEqual({ kind: 'signed-out' })
    await session.start()
    expect(open).not.toHaveBeenCalled()
    expect(api).not.toHaveBeenCalled()
  })

  it('restores once with the hint, waking the API beside it with no token', async () => {
    localStorage.setItem(HINT, '1')
    const session = make()
    expect(session.status).toEqual({ kind: 'restoring' })

    await Promise.all([session.start(), session.start()])

    expect(session.status).toEqual({ kind: 'signed-in', ...sam })
    expect(source.restore).toHaveBeenCalledTimes(1)
    expect(api.mock.calls).toEqual([[`${API}/v1/wake`, { keepalive: true, credentials: 'omit' }]])
  })

  it('does not wait on the wake, or mind it failing', async () => {
    api.mockRejectedValue(new TypeError('offline'))

    await signedIn()
  })

  it('signs out and clears the hint when the session is refused, which is no expiry', async () => {
    localStorage.setItem(HINT, '1')
    source.restore.mockResolvedValue(restored({ identity: null }))
    const session = make()
    await session.start()

    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(localStorage.getItem(HINT)).toBeNull()
    expect(session.expired).toBe(false)
  })

  it('keeps the hint and the status when the auth host is unreachable, until a retry', async () => {
    localStorage.setItem(HINT, '1')
    source.restore.mockRejectedValueOnce(new SessionError('unreachable'))
    const session = make()
    await session.start()

    expect(session.status).toEqual({ kind: 'restoring' })
    expect(session.unreachable).toBe(true)
    expect(localStorage.getItem(HINT)).toBe('1')
    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unreachable' })

    await session.retry()
    expect(session.status.kind).toBe('signed-in')
    expect(session.unreachable).toBe(false)

    await session.retry()
    expect(source.restore).toHaveBeenCalledTimes(2)
  })

  it('holds a fetch made during a retry until the retry settles', async () => {
    localStorage.setItem(HINT, '1')
    source.restore.mockRejectedValueOnce(new SessionError('unreachable'))
    const session = make()
    await session.start()

    void session.retry()
    expect((await session.fetch('/v1/saves')).status).toBe(204)
  })

  it('retries when the browser is back online, until it stops watching', async () => {
    localStorage.setItem(HINT, '1')
    open.mockRejectedValueOnce(new TypeError('the chunk did not load'))
    const session = make()
    const stop = session.watch()
    await session.start()
    expect(session.unreachable).toBe(true)

    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(session.status.kind).toBe('signed-in'))

    stop()
    session.unreachable = true
    window.dispatchEvent(new Event('online'))
    expect(source.restore).toHaveBeenCalledTimes(1)
  })

  it('starts signed out, and still signs in, when the browser blocks storage', async () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)

    expect(make().status).toEqual({ kind: 'signed-out' })
    const session = make({ pathname: '/auth/callback' })
    await session.start()
    expect(session.status.kind).toBe('signed-in')
  })
})

describe('coming back to the callback', () => {
  const callback = { pathname: '/auth/callback' }

  it('signs in, sets the hint and goes back, with no wake', async () => {
    source.restore.mockResolvedValue(restored({ appState: { returnTo: '/squad' } }))
    const session = make(callback)
    expect(session.status).toEqual({ kind: 'restoring' })

    expect(await session.start()).toBe(`${location.origin}/squad`)
    expect(session.status).toEqual({ kind: 'signed-in', ...sam })
    expect(session.signInFailed).toBe(false)
    expect(localStorage.getItem(HINT)).toBe('1')
    expect(api).not.toHaveBeenCalled()
  })

  it('goes back signed out, and says so, when the sign-in did not complete', async () => {
    source.restore.mockResolvedValue({ identity: null, appState: { returnTo: '/squad' } })
    const session = make(callback)

    expect(await session.start()).toBe(`${location.origin}/squad`)
    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(session.signInFailed).toBe(true)
  })

  it('goes home, and says so, when nothing could be loaded', async () => {
    open.mockRejectedValueOnce(new TypeError('the chunk did not load'))
    const session = make(callback)

    expect(await session.start()).toBe(`${location.origin}/`)
    expect(session.signInFailed).toBe(true)
  })

  it('goes home on a host with no accounts', async () => {
    const session = make({ ...callback, environment: null })

    expect(await session.start()).toBe(`${location.origin}/`)
    expect(session.signInFailed).toBe(false)
  })
})

describe('leaving to sign in or out', () => {
  it.each([
    ['signIn', 'redirectToSignIn'],
    ['signUp', 'redirectToSignUp'],
  ] as const)('%s wakes the API with keepalive, then redirects', async (act, redirect) => {
    const session = make()
    source[redirect].mockImplementation(async () => {
      expect(wakes()).toEqual([[`${API}/v1/wake`, { keepalive: true, credentials: 'omit' }]])
    })

    await session[act]('/squad')

    expect(source[redirect]).toHaveBeenCalledExactlyOnceWith({ returnTo: '/squad' })
    expect(session.signInFailed).toBe(false)
  })

  it('says so when the redirect cannot start, and clears that on the next try', async () => {
    open.mockRejectedValueOnce(new TypeError('the chunk did not load'))
    const session = make()

    await session.signIn('/')
    expect(session.signInFailed).toBe(true)

    await session.signIn('/')
    expect(session.signInFailed).toBe(false)
    expect(source.redirectToSignIn).toHaveBeenCalledTimes(1)
  })

  it('clears the hint before the logout redirect', async () => {
    const session = await signedIn()
    source.redirectToSignOut.mockImplementation(async () => {
      expect(localStorage.getItem(HINT)).toBeNull()
    })

    await session.signOut()

    expect(source.redirectToSignOut).toHaveBeenCalledTimes(1)
    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(session.expired).toBe(false)
  })

  it('clears what came from the account between the hint and the redirect', async () => {
    const session = await signedIn()
    const clear = vi.fn(async () => {
      expect(localStorage.getItem(HINT)).toBeNull()
      expect(source.redirectToSignOut).not.toHaveBeenCalled()
    })

    await session.signOut(clear)

    expect(clear).toHaveBeenCalledOnce()
    expect(source.redirectToSignOut).toHaveBeenCalledOnce()
  })

  it('says so when the logout redirect fails, signed out here all the same', async () => {
    const session = await signedIn()
    source.redirectToSignOut.mockRejectedValue(new Error('offline'))

    await session.signOut()

    expect(session.signOutFailed).toBe(true)
    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(localStorage.getItem(HINT)).toBeNull()
  })
})

describe('changing the password', () => {
  const MARKER = 'fmsp.changing-password'
  const comeBack = async () => {
    const session = make({ pathname: '/auth/callback' })
    await session.start()
    return session
  }
  afterEach(() => sessionStorage.removeItem(MARKER))

  it('signs in afresh and back to the page, and says so once', async () => {
    const session = await signedIn()
    await session.signInForNewPassword('/account')
    expect(source.redirectToSignIn).toHaveBeenCalledExactlyOnceWith(
      { returnTo: '/account' },
      { prompt: 'login' },
    )

    expect((await comeBack()).passwordChanged).toBe(true)
    // A refresh or Back to the callback.
    expect((await comeBack()).passwordChanged).toBe(false)
  })

  it('says nothing when that sign-in did not complete, then or later', async () => {
    await (await signedIn()).signInForNewPassword('/account')
    source.restore.mockResolvedValueOnce(restored({ identity: null }))

    expect((await comeBack()).passwordChanged).toBe(false)
    expect((await comeBack()).passwordChanged).toBe(false)
  })

  it.each(['signIn', 'signUp'] as const)('forgets a change given up on at %s', async (way) => {
    const session = await signedIn()
    await session.signInForNewPassword('/account')
    await session[way]('/squad')

    expect((await comeBack()).passwordChanged).toBe(false)
  })

  it('forgets it when the redirect cannot start', async () => {
    const session = await signedIn()
    source.redirectToSignIn.mockRejectedValueOnce(new Error('blocked'))
    await session.signInForNewPassword('/account')

    expect(session.signInFailed).toBe(true)
    expect(sessionStorage.getItem(MARKER)).toBeNull()
  })
})

describe('once the account is deleted', () => {
  it('forgets the session, as no expiry, without leaving for the logout', async () => {
    const session = await signedIn()
    session.expired = true
    session.forget()

    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(session.expired).toBe(false)
    expect(localStorage.getItem(HINT)).toBeNull()
    expect(source.redirectToSignOut).not.toHaveBeenCalled()
  })
})

describe('a fetch for an account that may be gone', () => {
  it('says it is gone at the API’s second 401 to any call, which is no expiry', async () => {
    const session = await signedIn()
    const ongone = (session.ongone = vi.fn())
    api.mockImplementation(async () => answer(401))

    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(ongone).toHaveBeenCalledOnce()
    expect(calls().map(bearer)).toEqual(['Bearer held-token', 'Bearer new-token'])
    expect(session.status.kind).toBe('signed-in')
    expect(session.expired).toBe(false)
  })

  it('says so at the API’s 401 when Kinde then refuses the refresh', async () => {
    const session = await signedIn()
    const ongone = (session.ongone = vi.fn())
    api.mockImplementation(async () => answer(401))
    source.token.mockImplementation(async ({ force }) => {
      if (force) {
        throw new SessionError('unauthenticated')
      }
      return 'held-token'
    })

    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(ongone).toHaveBeenCalledOnce()
    expect(session.expired).toBe(false)
  })

  it('expires as usual when Kinde refuses before anything is sent', async () => {
    const session = await signedIn()
    const ongone = (session.ongone = vi.fn())
    source.token.mockRejectedValue(new SessionError('unauthenticated'))

    await expect(session.fetch('/v1/account')).rejects.toMatchObject({
      kind: 'unauthenticated',
    })
    expect(ongone).not.toHaveBeenCalled()
    expect(session.expired).toBe(true)
  })

  it('says when the request is sent, and not before there is a token', async () => {
    const session = await signedIn()
    const onsend = vi.fn()
    source.token.mockRejectedValueOnce(new SessionError('unreachable'))
    await expect(session.fetch('/v1/account', {}, { onsend })).rejects.toThrow()
    expect(onsend).not.toHaveBeenCalled()

    await session.fetch('/v1/account', {}, { onsend })
    expect(onsend).toHaveBeenCalledOnce()
  })

  it('says when the token is refused, and when the request goes out again', async () => {
    const session = await signedIn()
    const said: string[] = []
    const says = { onsend: () => said.push('sent'), onrefused: () => said.push('refused') }
    api.mockImplementationOnce(async () => answer(401))
    await session.fetch('/v1/account', {}, says)
    expect(said).toEqual(['sent', 'refused', 'sent'])

    said.length = 0
    api.mockImplementationOnce(async () => answer(401))
    source.token.mockResolvedValueOnce('held-token')
    source.token.mockRejectedValueOnce(new SessionError('unreachable'))
    await expect(session.fetch('/v1/account', {}, says)).rejects.toThrow()
    expect(said).toEqual(['sent', 'refused'])
  })
})

describe('session.fetch', () => {
  it('sends the token to the API, keeping the caller’s request', async () => {
    const session = await signedIn()
    await session.fetch('/v1/saves', {
      method: 'POST',
      body: '{}',
      headers: { 'FMSP-Wire': '4' },
    })

    const [call] = calls()
    expect(String(call![0])).toBe(`${API}/v1/saves`)
    expect(call![1]).toMatchObject({ method: 'POST', body: '{}' })
    expect(new Headers(call![1]?.headers).get('FMSP-Wire')).toBe('4')
    expect(bearer(call!)).toBe('Bearer held-token')
    expect(source.token).toHaveBeenCalledExactlyOnceWith({ force: false })
  })

  it('never sends the token to another origin', async () => {
    const session = await signedIn()

    await expect(session.fetch('https://evil.example/v1/saves')).rejects.toThrow(TypeError)
    await expect(session.fetch('//evil.example/v1/saves')).rejects.toThrow(TypeError)
    expect(calls()).toEqual([])
  })

  it('waits for the boot restore', async () => {
    localStorage.setItem(HINT, '1')

    expect((await make().fetch('/v1/saves')).status).toBe(204)
  })

  it('gets one new token on a 401 and retries once', async () => {
    const session = await signedIn()
    api.mockResolvedValueOnce(answer(401))

    expect((await session.fetch('/v1/saves')).status).toBe(204)
    expect(calls().map(bearer)).toEqual(['Bearer held-token', 'Bearer new-token'])
    expect(session.status.kind).toBe('signed-in')
  })

  it('expires on a second 401, and calls nobody after that', async () => {
    const session = await signedIn()
    api.mockImplementation(async () => answer(401))

    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(session.expired).toBe(true)
    expect(localStorage.getItem(HINT)).toBeNull()
    expect(calls()).toHaveLength(2)

    source.token.mockClear()
    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(calls()).toHaveLength(2)
    expect(source.token).not.toHaveBeenCalled()
  })

  it('expires when the refresh is refused', async () => {
    const session = await signedIn()
    source.token.mockRejectedValue(new SessionError('unauthenticated'))

    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(session.expired).toBe(true)
    expect(calls()).toEqual([])
  })

  it('stays signed in when the auth host is unreachable', async () => {
    const session = await signedIn()
    source.token.mockRejectedValue(new SessionError('unreachable'))

    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unreachable' })
    expect(session.status.kind).toBe('signed-in')
    expect(session.expired).toBe(false)
    expect(localStorage.getItem(HINT)).toBe('1')
  })

  it('does not call a sign-out an expiry when an answer was still in flight', async () => {
    const session = await signedIn()
    let refuse!: (response: Response) => void
    api
      .mockResolvedValueOnce(answer(401))
      .mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)))
    const pending = session.fetch('/v1/saves')
    await vi.waitFor(() => expect(calls()).toHaveLength(2))

    await session.signOut()
    refuse(answer(401))

    await expect(pending).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(session.expired).toBe(false)
  })
})

describe('other tabs', () => {
  const hintRemoved = () =>
    window.dispatchEvent(new StorageEvent('storage', { key: HINT, newValue: null }))

  it('ends this session when another tab signs out, until it stops watching', async () => {
    const [watching, stopped] = [await signedIn(), await signedIn()]
    const stop = watching.watch()
    stopped.watch()()

    window.dispatchEvent(new StorageEvent('storage', { key: 'theme', newValue: null }))
    expect(watching.status.kind).toBe('signed-in')

    hintRemoved()
    expect(watching.status).toEqual({ kind: 'signed-out' })
    expect(watching.expired).toBe(true)
    await expect(watching.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(stopped.status.kind).toBe('signed-in')
    stop()
  })

  it('keeps the hint when another tab changed the user, whose session it now is', async () => {
    const session = await signedIn()
    source.token.mockRejectedValue(new SessionError('unauthenticated', true))

    await expect(session.fetch('/v1/saves')).rejects.toMatchObject({ kind: 'unauthenticated' })
    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(session.expired).toBe(true)
    expect(localStorage.getItem(HINT)).toBe('1')
  })
})

describe('the source the build picks', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is the seam only when the build asks for it', async () => {
    vi.stubEnv('VITE_AUTH_SEAM', 'true')
    localStorage.setItem(HINT, '1')
    const session = new Session({ environment, pathname: '/' })
    await session.start()

    // No token under the seam's key, so it answers "no session" by itself.
    expect(session.status).toEqual({ kind: 'signed-out' })
    expect(calls()).toEqual([])
  })

  it('is Kinde otherwise, whose refusal signs the user out', async () => {
    api.mockImplementation(async () => Response.json({ error: 'invalid_grant' }, { status: 400 }))
    localStorage.setItem(HINT, '1')
    const session = new Session({ environment, pathname: '/' })
    await session.start()

    expect(session.status).toEqual({ kind: 'signed-out' })
  })
})
