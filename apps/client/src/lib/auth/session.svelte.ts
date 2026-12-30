// The session (ADR 0025 §2): the one thing the app knows about accounts. It
// owns the status, the signed-in hint, the wake calls and `fetch`, the only way
// to make an authenticated API call. Nothing outside `auth/` sees a token.
import { environmentFor, type Environment } from './environment.ts'
import { returnUrl } from './return-to.ts'
import {
  CALLBACK_PATH,
  SessionError,
  isUnauthenticated,
  type Restored,
  type TokenSource,
} from './token-source.ts'

/** What the app says where the status is `unavailable`. */
export const NO_ACCOUNTS = "Accounts aren't available on this site"

export type SessionStatus =
  /** This host has no API. */
  | { readonly kind: 'unavailable' }
  /** The boot check hasn't settled. */
  | { readonly kind: 'restoring' }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'signed-in'; readonly userId: string; readonly email: string | null }

/** Tells boot to try the session (ADR 0025 §5). Never a token or a user id. */
const HINT_KEY = 'fmsp.signed-in'

// A browser that blocks storage throws here. The shell shows its blocking
// screen for that (ADR 0003 §5), so this must not fail first.
function hinted(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1'
  } catch {
    return false
  }
}

function keepHint(signedIn: boolean): void {
  try {
    if (signedIn) {
      localStorage.setItem(HINT_KEY, '1')
    } else {
      localStorage.removeItem(HINT_KEY)
    }
  } catch {
    // Without a hint, the next visit starts signed out.
  }
}

/**
 * The build picks the source, so a deployed bundle holds only Kinde's (ADR 0020
 * §7). Loaded on demand: a visitor with no account never fetches the SDK.
 */
async function openSource(environment: Environment): Promise<TokenSource> {
  if (import.meta.env.VITE_AUTH_SEAM === 'true') {
    return (await import('./seam.ts')).openSeam()
  }
  return (await import('./kinde.ts')).openKinde(environment.kinde)
}

/**
 * Set as *Change password* leaves for Kinde, so the return can say it worked
 * (ADR 0025 §3). For this tab only, and gone after one return.
 */
const CHANGING_PASSWORD_KEY = 'fmsp.changing-password'

const markPasswordChange = (): void => {
  try {
    sessionStorage.setItem(CHANGING_PASSWORD_KEY, '1')
  } catch {
    // The password still changes. Nothing says so afterwards.
  }
}

/** Whether the mark was there. */
const takePasswordChange = (): boolean => {
  try {
    const marked = sessionStorage.getItem(CHANGING_PASSWORD_KEY) !== null
    sessionStorage.removeItem(CHANGING_PASSWORD_KEY)
    return marked
  } catch {
    return false
  }
}

export interface FetchOptions {
  /** Called as the request goes out. Without it, the API was never asked. */
  readonly onsend?: () => void
  /** Called when the API refuses the token, so what was sent did nothing. */
  readonly onrefused?: () => void
}

export interface SessionOptions {
  readonly environment?: Environment | null
  readonly open?: (environment: Environment) => Promise<TokenSource>
  /** The page the app was opened on. */
  readonly pathname?: string
}

export class Session {
  status: SessionStatus = $state({ kind: 'signed-out' })
  /** The auth host couldn't be reached at boot. The status stays `restoring`. */
  unreachable = $state(false)
  /** The session ended without the user asking (ADR 0025 §7). */
  expired = $state(false)
  /** A sign-in didn't complete, until the user dismisses it. */
  signInFailed = $state(false)
  /** Kinde couldn't be told of a sign-out, until the user dismisses it. */
  signOutFailed = $state(false)
  /** This visit began by coming back from a password change, until `/account` has said so. */
  passwordChanged = $state(false)
  /**
   * Set once a delete of the account may have landed. The API's `401`, to any
   * call, is then an answer and not an expiry (ADR 0026 §8), and is told here.
   */
  ongone: (() => void) | null = null

  readonly #environment: Environment | null
  readonly #open: (environment: Environment) => Promise<TokenSource>
  readonly #onCallback: boolean
  #source: Promise<TokenSource> | null = null
  #started: Promise<string | null> | null = null

  constructor(options: SessionOptions = {}) {
    this.#environment =
      options.environment !== undefined ? options.environment : environmentFor(location.hostname)
    this.#open = options.open ?? openSource
    this.#onCallback = (options.pathname ?? location.pathname) === CALLBACK_PATH
    if (this.#environment === null) {
      this.status = { kind: 'unavailable' }
    } else if (this.#onCallback || hinted()) {
      this.status = { kind: 'restoring' }
    }
  }

  /**
   * Restore the session, once. On the callback route this finishes the sign-in
   * and resolves to the URL to go back to; anywhere else, to `null`.
   */
  start(): Promise<string | null> {
    this.#started ??= this.#start()
    return this.#started
  }

  async #start(): Promise<string | null> {
    if (this.status.kind !== 'restoring') {
      return this.#onCallback ? returnUrl(null, false) : null
    }
    if (!this.#onCallback) {
      this.#wake()
      await this.#restore()
      return null
    }
    const restored = await this.#restore()
    const completed = restored !== null && restored.identity !== null
    this.signInFailed = !completed
    this.passwordChanged = takePasswordChange() && completed
    return returnUrl(restored?.appState.returnTo, completed)
  }

  async #restore(): Promise<Restored | null> {
    this.unreachable = false
    let restored: Restored
    try {
      restored = await (await this.#tokens()).restore()
    } catch {
      this.unreachable = true
      return null
    }
    if (restored.identity === null) {
      this.#signedOut()
    } else {
      keepHint(true)
      this.expired = false
      this.status = { kind: 'signed-in', ...restored.identity }
    }
    return restored
  }

  /** Try an unreachable auth host again. Does nothing otherwise. */
  async retry(): Promise<void> {
    if (this.unreachable) {
      // `fetch` waits on `start`, so it waits on this too.
      this.#started = this.#restore().then(() => null)
      await this.#started
    }
  }

  /**
   * Retry when the browser is back online, and end this session when another tab
   * ends its own, which removes the hint. Returns the cleanup.
   */
  watch(win: Window = window): () => void {
    const retry = () => void this.retry()
    const follow = (event: StorageEvent) => {
      if (event.key === HINT_KEY && event.newValue === null) {
        this.#expire()
      }
    }
    win.addEventListener('online', retry)
    win.addEventListener('storage', follow)
    return () => {
      win.removeEventListener('online', retry)
      win.removeEventListener('storage', follow)
    }
  }

  /** Leave for Kinde's sign-in page, coming back to `returnTo`. */
  signIn(returnTo: string): Promise<void> {
    takePasswordChange()
    return this.#leave((source) => source.redirectToSignIn({ returnTo }))
  }

  /** Leave for Kinde's sign-up page, coming back to `returnTo`. */
  signUp(returnTo: string): Promise<void> {
    takePasswordChange()
    return this.#leave((source) => source.redirectToSignUp({ returnTo }))
  }

  /** Leave for the sign-in where Kinde asks for the new password (ADR 0026 §6). */
  async signInForNewPassword(returnTo: string): Promise<void> {
    markPasswordChange()
    await this.#leave((source) => source.redirectToSignIn({ returnTo }, { prompt: 'login' }))
    if (this.signInFailed) {
      takePasswordChange()
    }
  }

  async #leave(redirect: (source: TokenSource) => Promise<void>): Promise<void> {
    this.signInFailed = false
    this.#wake()
    try {
      await redirect(await this.#tokens())
    } catch {
      this.signInFailed = true
    }
  }

  /**
   * The hint goes first, so a logout that never comes back leaves none (§8).
   * `clear` then drops what came from the account, before the redirect.
   */
  async signOut(clear?: () => Promise<void>): Promise<void> {
    this.signOutFailed = false
    this.#signedOut()
    await clear?.()
    try {
      await (await this.#tokens()).redirectToSignOut()
    } catch {
      this.signOutFailed = true
    }
  }

  /** The account is deleted: signed out here, with Kinde's logout still to come (ADR 0026 §8). */
  forget(): void {
    this.expired = false
    this.#signedOut()
  }

  /**
   * `fetch` with the user's token, for a path on the API (server ADR 0015 §4).
   * A `401` gets one new token and one retry; a second ends the session. Throws
   * `SessionError` when there is no token to send, and as `fetch` does when the
   * API can't be reached.
   */
  async fetch(
    path: string,
    init: RequestInit = {},
    { onsend, onrefused }: FetchOptions = {},
  ): Promise<Response> {
    await this.start()
    const response = await this.#send(path, init, { force: false, onsend })
    if (response.status !== 401) {
      return response
    }
    onrefused?.()
    const refused = this.ongone ? response : undefined
    const retried = await this.#send(path, init, { force: true, refused, onsend })
    if (retried.status === 401) {
      if (this.ongone) {
        this.ongone()
      } else {
        this.#expire()
      }
      throw new SessionError('unauthenticated')
    }
    return retried
  }

  /** `refused` is the `401` to settle for if Kinde has no new token either. */
  async #send(
    path: string,
    init: RequestInit,
    { force, refused, onsend }: { force: boolean; refused?: Response; onsend?: () => void },
  ): Promise<Response> {
    if (this.status.kind !== 'signed-in') {
      throw new SessionError(this.unreachable ? 'unreachable' : 'unauthenticated')
    }
    const { apiOrigin } = this.#environment!
    // Read once and thrown away, so nothing needs to react to it.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const url = new URL(path, apiOrigin)
    if (url.origin !== apiOrigin) {
      throw new TypeError(`session.fetch sends the token to the API only, not ${url.origin}`)
    }
    let token: string
    try {
      token = await (await this.#tokens()).token({ force })
    } catch (error) {
      if (isUnauthenticated(error)) {
        if (refused && !error.userChanged) {
          return refused
        }
        this.#expire(error.userChanged)
      }
      throw error
    }
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    onsend?.()
    return fetch(url, { ...init, headers })
  }

  /**
   * Not after a sign-out: an answer still in flight then is no expiry. When
   * another tab changed the user, the hint is theirs, and stays.
   */
  #expire(userChanged = false): void {
    if (this.status.kind === 'signed-in') {
      this.expired = true
      this.#signedOut(userChanged)
    }
  }

  #signedOut(hint = false): void {
    keepHint(hint)
    this.status = { kind: 'signed-out' }
  }

  /** Boot the API early (ADR 0025 §6). No token, and nobody waits on it. */
  #wake(): void {
    fetch(`${this.#environment!.apiOrigin}/v1/wake`, {
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {})
  }

  /** The source, opened once. A failed load is tried again next time. */
  #tokens(): Promise<TokenSource> {
    this.#source ??= this.#open(this.#environment!).catch((error: unknown) => {
      this.#source = null
      throw error
    })
    return this.#source
  }
}

/** The one session. */
export const session = new Session()
