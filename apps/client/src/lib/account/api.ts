// The two calls `/account` makes (server ADRs 0018, 0019). Neither is retried
// here: the user asks again, and the dialogs say what an unclear answer means.
import { errorEnvelopeSchema, WIRE_HEADER, WIRE_VERSION } from '@thoross/fm-squad-planner-shared'
import { session, type FetchOptions } from '#lib/auth/session.svelte.ts'
import { isUnauthenticated } from '#lib/auth/token-source.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'

/**
 * shortcut: a guess that leaves room for a cold start. Set it from measured
 * times once staging has some.
 */
export const ACCOUNT_TIMEOUT_MS = 20_000

/** Typed to confirm where there is no email to type, and always what the API is sent. */
export const DELETE_WORDS = 'delete-account'

const call = async (path: string, init: RequestInit, options?: FetchOptions): Promise<Response> => {
  const signal = AbortSignal.timeout(ACCOUNT_TIMEOUT_MS)
  // The signal stops the request only. A token that never comes has to be given up on too.
  const timedOut = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  })
  const headers = new Headers(init.headers)
  headers.set(WIRE_HEADER, String(WIRE_VERSION))
  const response = await Promise.race([
    session.fetch(path, { ...init, headers, signal }, options),
    timedOut,
  ])
  // Trying again can't help a page the API is too new for: only a reload can.
  if (response.status === 426) {
    activeSave.status = 'outdated'
  }
  return response
}

/** `expired`: the session ended, which has its own dialog. */
export type PasswordChange = 'started' | 'limited' | 'failed' | 'expired'

/** Have Kinde ask for a new password at the next sign-in. */
export const startPasswordChange = async (): Promise<PasswordChange> => {
  try {
    const response = await call('/v1/account/password-change', { method: 'POST' })
    if (response.status === 204) {
      return 'started'
    }
    const refusal = errorEnvelopeSchema.safeParse(await response.json())
    return refusal.data?.error.reason === 'password_change' ? 'limited' : 'failed'
  } catch (error) {
    return isUnauthenticated(error) ? 'expired' : 'failed'
  }
}

export type AccountDelete =
  | 'deleted'
  /** Nobody could say. It may be gone. */
  | 'unconfirmed'
  /** The API was never asked. */
  | 'unsent'
  /** The API said no, and deleted nothing. */
  | 'refused'
  | 'expired'

export const deleteAccount = async (): Promise<AccountDelete> => {
  let sent = false
  try {
    const { status } = await call(
      '/v1/account',
      {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: DELETE_WORDS }),
      },
      { onsend: () => (sent = true), onrefused: () => (sent = false) },
    )
    if (status === 204) {
      return 'deleted'
    }
    return status >= 500 ? 'unconfirmed' : 'refused'
  } catch (error) {
    if (isUnauthenticated(error)) {
      return 'expired'
    }
    return sent ? 'unconfirmed' : 'unsent'
  }
}
