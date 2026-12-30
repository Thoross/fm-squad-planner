// The Kinde adapter over the real SDK, with only the network and the redirect
// faked. Specs run on localhost, where the SDK keeps the refresh token in
// localStorage; `onOurDomain` puts it in the cookie mode staging and prod use.
import { StorageKeys, getActiveStorage, storageSettings } from '@kinde-oss/kinde-auth-pkce-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { environmentFor } from '#lib/auth/environment.ts'
import { openKinde } from '#lib/auth/kinde.ts'
import { jwt } from './testing/jwt'

const { kinde } = environmentFor('staging.fmsquad.app')!
const sam = { sub: 'kp_sam', email: 'sam@example.com' }
const page = location.href

const issue = (secondsLeft = 900, id: object = sam) => ({
  access_token: jwt({ sub: 'kp_sam' }, secondsLeft),
  id_token: jwt(id, secondsLeft),
  refresh_token: 'refresh-2',
  expires_in: secondsLeft,
})
const refused = (status: number, error: string) => Response.json({ error }, { status })
const network = vi.fn<typeof fetch>()
const form = (call = 0) =>
  Object.fromEntries(new URLSearchParams(String(network.mock.calls[call]![1]!.body)))

/** Hold the SDK's flag at what it is off localhost, whatever the SDK sets. */
const onOurDomain = () =>
  Object.defineProperty(storageSettings, 'useInsecureForRefreshToken', {
    configurable: true,
    get: () => false,
    set: () => {},
  })
const onLocalhost = () =>
  Object.defineProperty(storageSettings, 'useInsecureForRefreshToken', {
    configurable: true,
    writable: true,
    value: true,
  })

/** Leave for Kinde, and answer where the SDK sent the browser. */
async function leave(
  act: 'redirectToSignIn' | 'redirectToSignUp',
  returnTo: string,
  options?: { prompt: 'login' },
) {
  // Specs run in a frame, where the SDK opens a popup and waits on it.
  const go = vi.spyOn(window, 'open').mockReturnValue({} as Window)
  await (await openKinde(kinde))[act]({ returnTo }, options)
  await vi.waitFor(() => expect(go).toHaveBeenCalled())
  return new URL(String(go.mock.calls[0]![0]))
}

beforeEach(async () => {
  onLocalhost()
  // The SDK's in-memory store outlives a client, as it would not a page load.
  await getActiveStorage()?.removeItems(
    StorageKeys.accessToken,
    StorageKeys.idToken,
    StorageKeys.refreshToken,
  )
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('fetch', network)
  network.mockReset().mockImplementation(async () => Response.json(issue()))
  // The SDK logs every refusal.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  history.replaceState(history.state, '', page)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

describe('leaving for Kinde', () => {
  it('asks for our audience and the email scope, coming back to the callback', async () => {
    const url = await leave('redirectToSignIn', '/squad')

    expect(url.origin + url.pathname).toBe('https://auth.staging.fmsquad.app/oauth2/auth')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: kinde.clientId,
      audience: kinde.audience,
      redirect_uri: `${location.origin}/auth/callback`,
      scope: 'openid profile email offline',
      code_challenge_method: 'S256',
    })
    expect(url.searchParams.get('prompt')).toBeNull()
  })

  it('asks Kinde to sign the user in afresh only when told to', async () => {
    const afresh = await leave('redirectToSignIn', '/account', { prompt: 'login' })
    expect(afresh.searchParams.get('prompt')).toBe('login')
    vi.restoreAllMocks()

    const plain = await leave('redirectToSignIn', '/account')
    expect(plain.searchParams.get('prompt')).toBeNull()
  })

  it('asks for sign-up with Create an account', async () => {
    const url = await leave('redirectToSignUp', '/')

    expect(url.searchParams.get('prompt')).toBe('create')
  })

  it('signs out through Kinde, back to this origin', async () => {
    const go = vi.spyOn(window, 'open').mockReturnValue({} as Window)
    void (await openKinde(kinde)).redirectToSignOut()

    await vi.waitFor(() => expect(go).toHaveBeenCalled())
    expect(go.mock.calls[0]![0]).toBe(
      `${kinde.domain}/logout?${new URLSearchParams({ redirect: location.origin })}`,
    )
  })
})

describe('coming back from Kinde', () => {
  async function comeBack(answer: Record<string, string>) {
    const state = (await leave('redirectToSignIn', '/squad')).searchParams.get('state')!
    network.mockClear()
    history.replaceState(
      history.state,
      '',
      `/auth/callback?${new URLSearchParams({ state, ...answer })}`,
    )
    return openKinde(kinde)
  }

  it('exchanges the code once, and says who signed in and where they were', async () => {
    const source = await comeBack({ code: 'the-code' })

    expect(await source.restore()).toMatchObject({
      identity: { userId: 'kp_sam', email: 'sam@example.com' },
      appState: { returnTo: '/squad' },
    })
    expect(network).toHaveBeenCalledTimes(1)
    expect(form()).toMatchObject({ grant_type: 'authorization_code', code: 'the-code' })
  })

  it('has no identity, but still knows where they were, when they cancelled', async () => {
    const source = await comeBack({ error: 'access_denied' })

    expect(await source.restore()).toMatchObject({
      identity: null,
      appState: { returnTo: '/squad' },
    })
  })

  it('has no identity when Kinde refuses the code', async () => {
    network.mockImplementation(async () => refused(400, 'invalid_grant'))
    const source = await comeBack({ code: 'used' })

    expect(await source.restore()).toMatchObject({
      identity: null,
      appState: { returnTo: '/squad' },
    })
  })

  it('has no identity for a state it never sent', async () => {
    history.replaceState(history.state, '', '/auth/callback?code=stolen&state=forged')
    const source = await openKinde(kinde)

    expect(await source.restore()).toEqual({ identity: null, appState: {} })
    expect(network).not.toHaveBeenCalled()
  })
})

describe('the refresh on our auth domain', () => {
  beforeEach(onOurDomain)

  it('restores through the cookie alone, keeping no token in storage', async () => {
    const source = await openKinde(kinde)

    expect((await source.restore()).identity).toEqual({
      userId: 'kp_sam',
      email: 'sam@example.com',
    })
    expect(network).toHaveBeenCalledTimes(1)
    expect(String(network.mock.calls[0]![0])).toBe(`${kinde.domain}/oauth2/token`)
    expect(network.mock.calls[0]![1]).toMatchObject({ method: 'POST', credentials: 'include' })
    expect(form()).toEqual({ grant_type: 'refresh_token', client_id: kinde.clientId })
    expect(JSON.stringify({ ...localStorage })).not.toContain('refresh-2')
  })

  it('falls back to no email when the ID token has no such claim', async () => {
    network.mockImplementation(async () => Response.json(issue(900, { sub: 'kp_sam' })))

    expect((await (await openKinde(kinde)).restore()).identity).toEqual({
      userId: 'kp_sam',
      email: null,
    })
  })

  // Kinde's own answer to a request with no cookie is `invalid_request`.
  it.each([
    [400, 'invalid_grant'],
    [400, 'invalid_request'],
    [401, 'invalid_client'],
  ])('has no session on a %i %s', async (status, error) => {
    network.mockImplementation(async () => refused(status, error))
    const source = await openKinde(kinde)

    expect((await source.restore()).identity).toBeNull()
    await expect(source.token({ force: true })).rejects.toMatchObject({ kind: 'unauthenticated' })
  })

  it.each([
    ['is offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['is down', async () => refused(503, 'temporarily_unavailable')],
    ['answers with a page', async () => new Response('<html>', { status: 200 })],
  ])('cannot tell when the auth host %s', async (_, answer) => {
    network.mockImplementation(answer)
    const source = await openKinde(kinde)

    await expect(source.restore()).rejects.toMatchObject({ kind: 'unreachable' })
  })

  it('holds a token until under 2 minutes remain, or a new one is forced', async () => {
    network.mockImplementationOnce(async () => Response.json(issue(130)))
    const source = await openKinde(kinde)
    const first = await source.token({ force: false })
    expect(await source.token({ force: false })).toBe(first)
    expect(network).toHaveBeenCalledTimes(1)

    network.mockImplementationOnce(async () => Response.json(issue(110)))
    const second = await source.token({ force: true })
    expect(second).not.toBe(first)
    expect(network).toHaveBeenCalledTimes(2)

    expect(await source.token({ force: false })).not.toBe(second)
    expect(network).toHaveBeenCalledTimes(3)
  })

  it('ends the session when another tab has signed in as someone else', async () => {
    const source = await openKinde(kinde)
    await source.restore()
    network.mockImplementation(async () =>
      Response.json({ ...issue(), access_token: jwt({ sub: 'kp_alex' }) }),
    )

    await expect(source.token({ force: true })).rejects.toMatchObject({
      kind: 'unauthenticated',
      userChanged: true,
    })
    // Nor is their token held for the next call.
    await expect(source.token({ force: false })).rejects.toMatchObject({ kind: 'unauthenticated' })
  })

  it('waits for another tab’s refresh, which replaces the cookie', async () => {
    const [tab, other] = [await openKinde(kinde), await openKinde(kinde)]
    let answer!: (response: Response) => void
    network.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))

    const first = tab.token({ force: true })
    const second = other.token({ force: true })
    await vi.waitFor(() => expect(network).toHaveBeenCalled())
    // Long enough for the second to have been sent, were it not waiting.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(network).toHaveBeenCalledTimes(1)

    answer(Response.json(issue()))
    await Promise.all([first, second])
    expect(network).toHaveBeenCalledTimes(2)
  })

  it('refreshes once for calls made together', async () => {
    const source = await openKinde(kinde)
    await Promise.all([source.token({ force: false }), source.token({ force: false })])

    expect(network).toHaveBeenCalledTimes(1)
  })
})

describe('the refresh on localhost', () => {
  it('sends and replaces the refresh token the SDK keeps', async () => {
    const source = await openKinde(kinde)
    expect(storageSettings.useInsecureForRefreshToken).toBe(true)
    await source.token({ force: true })
    await source.token({ force: true })

    expect(network.mock.calls[1]![1]).toMatchObject({ credentials: 'omit' })
    expect(form(1)).toMatchObject({ refresh_token: 'refresh-2' })
  })
})
