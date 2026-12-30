// What the session needs from whoever issues tokens (ADR 0025 §2). Private to
// `auth/`: the rest of the app sees only `session`, and `isUnauthenticated` for
// what `session.fetch` throws.

/** Where sign-in comes back to. The hostname's registered callback in Kinde. */
export const CALLBACK_PATH = '/auth/callback'

/** All that survives the redirect. Checked on the way back, never trusted. */
export interface AppState {
  readonly returnTo?: unknown
}

export interface Identity {
  /** The token's `sub`. */
  readonly userId: string
  /** `null` when the ID token has no `email` claim (ADR 0026 §9). */
  readonly email: string | null
}

export interface Restored {
  /** `null` when there is no session, or a sign-in didn't complete. */
  readonly identity: Identity | null
  readonly appState: AppState
}

/** `restore` and `token` throw `SessionError`. */
export interface TokenSource {
  /** Pick up the session at boot. On the callback route, finish the sign-in. */
  restore(): Promise<Restored>
  /** A token with time left on it, or a new one with `force`. */
  token(options: { force: boolean }): Promise<string>
  /** `prompt: 'login'` asks for the user again, though Kinde still has a session. */
  redirectToSignIn(appState: AppState, options?: { prompt: 'login' }): Promise<void>
  redirectToSignUp(appState: AppState): Promise<void>
  redirectToSignOut(): Promise<void>
}

/**
 * `unauthenticated`: the session is over. `unreachable`: nobody could say, so
 * nothing about the session changes.
 */
export class SessionError extends Error {
  override readonly name = 'SessionError'
  constructor(
    readonly kind: 'unauthenticated' | 'unreachable',
    /** Another tab signed in as someone else, so a session exists, but not this one. */
    readonly userChanged = false,
  ) {
    super(kind)
  }
}

export const isUnauthenticated = (error: unknown): error is SessionError =>
  error instanceof SessionError && error.kind === 'unauthenticated'
