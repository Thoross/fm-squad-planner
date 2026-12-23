// Where a sign-in goes back to. It has been out of the app and back, so only a
// path on this origin is followed (ADR 0025 §3).
import { CALLBACK_PATH } from './token-source.ts'

/** Opened signed out, these go to sign-in, so a failed return would loop. */
const ACCOUNT_ROUTES = ['/account', '/saves']

/** An absolute URL on this origin: the page to show after a sign-in. */
export function returnUrl(returnTo: unknown, completed: boolean): string {
  const home = `${location.origin}/`
  if (typeof returnTo !== 'string' || !returnTo.startsWith('/')) {
    return home
  }
  if (!URL.canParse(returnTo, location.origin)) {
    return home
  }
  const url = new URL(returnTo, location.origin)
  const loops =
    url.pathname === CALLBACK_PATH || (!completed && ACCOUNT_ROUTES.includes(url.pathname))
  return url.origin === location.origin && !loops ? url.href : home
}
