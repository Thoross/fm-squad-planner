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
import type { KindeConfig } from './environment'
import {
  CALLBACK_PATH,
  SessionError,
  type AppState,
  type Restored,
  type TokenSource,
} from './token-source'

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
  // The SDK keeps the refresh token in localStorage on localhost, where the
  // cookie is third-party.
  const kept = storageSettings.useInsecureForRefreshToken ? getInsecureStorage()! : null

  async function requestTokens(): Promise<void> {
    const body = new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId })
    if (kept !== null) {
      body.set('refresh_token', String(await kept.getSessionItem(StorageKeys.refreshToken)))
    }
    let status: number
    let issued: { access_token: string; id_token: string; refresh_token: string }
    try {
      const response = await fetch(`${domain}/oauth2/token`, {
        method: 'POST',
        credentials: kept === null ? 'include' : 'omit',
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
    await kept?.setSessionItem(StorageKeys.refreshToken, issued.refresh_token)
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
      if ((error as SessionError).kind === 'unauthenticated') {
        return { identity: null, appState }
      }
      throw error
    }
    const claims = await getDecodedToken()
    const user = await client.getUserProfile()
    return {
      identity: { userId: claims!.sub, email: user?.email ?? null },
      appState,
    }
  }

  return {
    restore,
    token,
    redirectToSignIn: ({ returnTo }) => client.login({ app_state: { returnTo } }),
    redirectToSignUp: ({ returnTo }) => client.register({ app_state: { returnTo } }),
    redirectToSignOut: () => client.logout({ redirectUrl: location.origin }),
  }
}
