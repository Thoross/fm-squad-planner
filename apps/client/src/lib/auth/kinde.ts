// The Kinde token source. The SDK does the PKCE redirect, the code exchange and
// the logout. The refresh is ours (ADR 0025 §2): the SDK reports a refused
// refresh and an unreachable host alike, and its restore looks for the httpOnly
// cookie in `document.cookie`, so on our auth domain it never refreshes at boot.
import createKindeClient, {
  StorageKeys,
  clearRefreshTimer,
  getActiveStorage,
  getDecodedToken,
  getInsecureStorage,
  isTokenExpired,
  storageSettings,
} from '@kinde-oss/kinde-auth-pkce-js'
import type { KindeConfig } from './environment.ts'
import {
  CALLBACK_PATH,
  SessionError,
  isUnauthenticated,
  type AppState,
  type Restored,
  type TokenSource,
} from './token-source.ts'

/** Refresh with less than this left, so a cold start can't outlast the token. */
const REFRESH_UNDER_SECONDS = 120
const REFRESH_TIMEOUT_MS = 10_000

/**
 * The SDK drops `app_state` when Kinde sends back an error, such as a cancelled
 * sign-in, so read the copy it keeps. The staging journey pins the key.
 */
function keptAppState(): AppState {
  const state = new URLSearchParams(location.search).get('state')
  const kept = sessionStorage.getItem(`pkce-code-verifier-app-state-${state}`)
  return kept === null ? {} : (JSON.parse(kept) as AppState)
}

export async function openKinde(config: KindeConfig): Promise<TokenSource> {
  const { domain, clientId, audience, useLocalStorage } = config
  const onCallback = location.pathname === CALLBACK_PATH
  const appState = onCallback ? keptAppState() : {}
  let signedIn = false
  const client = await createKindeClient({
    domain,
    client_id: clientId,
    audience,
    is_dangerously_use_local_storage: useLocalStorage,
    redirect_uri: `${location.origin}${CALLBACK_PATH}`,
    // `email` is what the delete dialog asks for (ADR 0026 §9).
    scope: 'openid profile email offline',
    on_redirect_callback: () => {
      signedIn = true
    },
  })
  // Stop the SDK's own refreshes. Two refreshers would replay a rotated token.
  client.destroy()
  clearRefreshTimer()

  const tokens = getActiveStorage()!
  // `null` where the refresh token is in Kinde's cookie. On localhost that cookie
  // is third-party, so the SDK keeps the token in localStorage instead.
  const refreshTokens = storageSettings.useInsecureForRefreshToken ? getInsecureStorage()! : null

  /** Who `restore` signed in. */
  let userId: string | null = null

  async function requestTokens(): Promise<void> {
    const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId })
    if (refreshTokens !== null) {
      body.set(
        'refresh_token',
        String(await refreshTokens.getSessionItem(StorageKeys.refreshToken)),
      )
    }
    let status: number
    let issued: { access_token: string; id_token: string; refresh_token: string }
    try {
      const response = await fetch(`${domain}/oauth2/token`, {
        method: 'POST',
        credentials: refreshTokens === null ? 'include' : 'omit',
        body,
        signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
      })
      status = response.status
      issued = await response.json()
    } catch {
      throw new SessionError('unreachable')
    }
    // Kinde answers a missing cookie with `invalid_request`, not
    // `invalid_grant`, so the status decides.
    if (status === 400 || status === 401) {
      throw new SessionError('unauthenticated')
    }
    if (status !== 200) {
      throw new SessionError('unreachable')
    }
    await tokens.setItems({
      [StorageKeys.accessToken]: issued.access_token,
      [StorageKeys.idToken]: issued.id_token,
    })
    await refreshTokens?.setSessionItem(StorageKeys.refreshToken, issued.refresh_token)
    // Tabs share the cookie, so another may have signed in as someone else.
    if (userId !== null && (await getDecodedToken())!.sub !== userId) {
      await tokens.removeItems(StorageKeys.accessToken, StorageKeys.idToken)
      throw new SessionError('unauthenticated', true)
    }
  }

  let refreshing: Promise<void> | null = null
  /** One at a time, across tabs too: each refresh replaces the shared cookie. */
  function refresh(): Promise<void> {
    refreshing ??= navigator.locks.request('fmsp.token-refresh', requestTokens).finally(() => {
      refreshing = null
    })
    return refreshing
  }

  async function token({ force }: { force: boolean }): Promise<string> {
    if (force || (await isTokenExpired({ threshold: REFRESH_UNDER_SECONDS }))) {
      await refresh()
    }
    return (await tokens.getSessionItem(StorageKeys.accessToken)) as string
  }

  async function restore(): Promise<Restored> {
    if (onCallback && !signedIn) {
      return { identity: null, appState }
    }
    try {
      await token({ force: false })
    } catch (error) {
      if (isUnauthenticated(error)) {
        return { identity: null, appState }
      }
      throw error
    }
    userId = (await getDecodedToken())!.sub
    const user = await client.getUserProfile()
    return {
      identity: { userId, email: user?.email ?? null },
      appState,
    }
  }

  return {
    restore,
    token,
    redirectToSignIn: ({ returnTo }, options) =>
      client.login({ app_state: { returnTo }, ...options }),
    redirectToSignUp: ({ returnTo }) => client.register({ app_state: { returnTo } }),
    redirectToSignOut: () => client.logout({ redirectUrl: location.origin }),
  }
}
