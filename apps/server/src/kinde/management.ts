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
  // PATCH /api/v1/user?id=<subject> setting is_password_reset_requested, so
  // Kinde asks for a new password at the next sign-in (ADR 0019 §2).
  requestPasswordReset(subject: string): Promise<boolean>
  // GET /api/v1/users, every page: the id of every user Kinde holds, or
  // undefined if any page failed, so a partial list is never mistaken for a
  // whole one. Each page has the timeout to itself.
  listUserIds(): Promise<Set<string> | undefined>
  // GET /api/v1/user?id=<subject>: true if Kinde holds the user, false only on
  // Kinde's 400 USER_INVALID, and undefined for any other answer.
  userExists(subject: string): Promise<boolean | undefined>
}

export const KINDE_TIMEOUT_MS = 5000

// A cached token is replaced this long before Kinde says it expires, so a
// token never runs out between the check and the call.
const EXPIRY_MARGIN_MS = 60_000

// Kinde's largest page on a GET that takes page_size.
const USERS_PAGE_SIZE = 500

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

  // One call, mint included, under one timeout. `read` gets the response and
  // answers the call's result. Any throw, such as a timeout, a refused
  // connection or a body that is not JSON, answers `failed`.
  const request = async <T>(
    method: string,
    path: string,
    body: unknown,
    read: (res: Response) => Promise<T>,
    failed: T,
  ): Promise<T> => {
    const signal = AbortSignal.timeout(timeoutMs)
    try {
      const token = await mint(signal)
      if (token === undefined) return failed
      const res = await fetch(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal,
      })
      return await read(res)
    } catch {
      return failed
    }
  }

  const call = (method: string, path: string, body?: unknown): Promise<boolean> =>
    request(
      method,
      path,
      body,
      async (res) => {
        // Drain the body so the connection can be reused.
        await res.arrayBuffer()
        return res.ok
      },
      false,
    )

  type UsersPage = { ids: string[]; next: string | undefined }

  const usersPage = (nextToken: string | undefined) =>
    request<UsersPage | undefined>(
      'GET',
      `/api/v1/users?${new URLSearchParams({
        page_size: String(USERS_PAGE_SIZE),
        ...(nextToken === undefined ? {} : { next_token: nextToken }),
      }).toString()}`,
      undefined,
      async (res) => {
        if (!res.ok) {
          await res.arrayBuffer()
          return undefined
        }
        const page = (await res.json()) as { users?: unknown; next_token?: unknown }
        // Kinde sends null for no users. A body without the field is not an
        // empty list.
        const users = page.users === null ? [] : page.users
        if (!Array.isArray(users)) return undefined
        const ids = (users as { id?: unknown }[]).map((user) => user.id)
        if (!ids.every((id): id is string => typeof id === 'string')) return undefined
        return { ids, next: typeof page.next_token === 'string' ? page.next_token : undefined }
      },
      undefined,
    )

  const listUserIds = async (): Promise<Set<string> | undefined> => {
    const ids = new Set<string>()
    let next: string | undefined
    do {
      const page = await usersPage(next)
      if (page === undefined) return undefined
      for (const id of page.ids) ids.add(id)
      // An empty page, or an empty token, ends the walk.
      next = page.ids.length > 0 ? page.next : undefined
    } while (next)
    return ids
  }

  const userPath = (subject: string) =>
    `/api/v1/user?${new URLSearchParams({ id: subject }).toString()}`

  return {
    deleteUser: (subject) => call('DELETE', userPath(subject)),
    requestPasswordReset: (subject) =>
      call('PATCH', userPath(subject), { is_password_reset_requested: true }),
    listUserIds,
    userExists: (subject) =>
      request<boolean | undefined>(
        'GET',
        userPath(subject),
        undefined,
        async (res) => {
          if (res.status !== 400) {
            await res.arrayBuffer()
            return res.ok ? true : undefined
          }
          // Kinde's answer for a user it does not hold is a 400, not a 404, so
          // the code tells it from any other refusal.
          const { errors } = (await res.json()) as { errors?: { code?: unknown }[] }
          return errors?.[0]?.code === 'USER_INVALID' ? false : undefined
        },
        undefined,
      ),
  }
}
