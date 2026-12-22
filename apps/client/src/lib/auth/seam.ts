// The token seam (ADR 0020 §7): signs a test in with a test-issuer token in
// place of Kinde. It is an auth bypass, so only a build made with
// VITE_AUTH_SEAM=true holds it, and `npm run check:seam` fails CI if the
// deployed build does.
import { CALLBACK_PATH, SessionError, type AppState, type TokenSource } from './token-source.ts'

/**
 * The localStorage key a test puts its token under, and the string
 * `check:seam` looks for in the bundle.
 */
export const SEAM_MARKER = 'fmsp-auth-seam'

function claimsOf(token: string): { sub: string; email?: string } {
  const payload = token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/')
  return JSON.parse(atob(payload))
}

async function comeBack({ returnTo }: AppState): Promise<void> {
  const query = new URLSearchParams({ returnTo: String(returnTo) })
  window.open(`${CALLBACK_PATH}?${query}`, '_self')
}

export function openSeam(): TokenSource {
  const held = () => localStorage.getItem(SEAM_MARKER)
  return {
    async restore() {
      const token = held()
      const claims = token === null ? null : claimsOf(token)
      return {
        identity: claims && { userId: claims.sub, email: claims.email ?? null },
        appState: { returnTo: new URLSearchParams(location.search).get('returnTo') },
      }
    },
    async token() {
      const token = held()
      if (token === null) {
        throw new SessionError('unauthenticated')
      }
      return token
    },
    redirectToSignIn: comeBack,
    redirectToSignUp: comeBack,
    async redirectToSignOut() {
      localStorage.removeItem(SEAM_MARKER)
      window.open('/', '_self')
    },
  }
}
