// Kinde's Management API, as the API calls it (ADR 0016 §3, ADR 0019 §3).
//
// The token is minted with client credentials on the first call and cached
// until shortly before it expires. Cloud Run scales to zero, so minting at
// startup would spend one of Free's M2M tokens on every cold start.
//
// Every call is best effort from its caller's side: it answers whether Kinde
// confirmed it and never throws. One timeout covers the mint and the call
// together, so a request never waits on Kinde for longer than that.
//
// Nothing here logs. A subject is a Kinde identifier, and ADR 0018 §7 keeps
// it out of the logs; the caller logs only an error kind.

export interface KindeConfig {
  // The environment's Kinde domain, such as https://<subdomain>.kinde.com.
  // The Management API lives under /api, and that is also the token audience.
  readonly url: string
  readonly clientId: string
  readonly clientSecret: string
  // The whole call's budget, mint included. About 5 s (ADR 0018 §3).
  readonly timeoutMs?: number
}

export interface KindeManagement {
  // DELETE /api/v1/user?id=<subject>. True only on Kinde's 2xx.
  deleteUser(subject: string): Promise<boolean>
}

export const KINDE_TIMEOUT_MS = 5000

// A cached token is replaced this long before Kinde says it expires, so a
// token never runs out between the check and the call.
const EXPIRY_MARGIN_MS = 60_000

type CachedToken = { value: string; expiresAt: number }

export function createKindeManagement(
  config: KindeConfig,
  now: () => Date = () => new Date(),
): KindeManagement {
  const base = config.url.replace(/\/+$/, '')
  const timeoutMs = config.timeoutMs ?? KINDE_TIMEOUT_MS
  let cached: CachedToken | undefined

  const mint = async (signal: AbortSignal): Promise<string | undefined> => {
    if (cached !== undefined && now().getTime() < cached.expiresAt - EXPIRY_MARGIN_MS) {
      return cached.value
    }
    const res = await fetch(`${base}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: config.clientId,
        client_secret: config.clientSecret,
        audience: `${base}/api`,
      }),
      signal,
    })
    if (!res.ok) return undefined
    const body = (await res.json()) as { access_token?: unknown; expires_in?: unknown }
    if (typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
      return undefined
    }
    cached = { value: body.access_token, expiresAt: now().getTime() + body.expires_in * 1000 }
    return cached.value
  }

  const call = async (method: string, path: string): Promise<boolean> => {
    const signal = AbortSignal.timeout(timeoutMs)
    try {
      const token = await mint(signal)
      if (token === undefined) return false
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}` },
        signal,
      })
      // Drain the body so the connection can be reused.
      await res.arrayBuffer()
      return res.ok
    } catch {
      // A timeout, a refused connection or a body that is not JSON.
      return false
    }
  }

  return {
    deleteUser: (subject) =>
      call('DELETE', `/api/v1/user?${new URLSearchParams({ id: subject }).toString()}`),
  }
}
