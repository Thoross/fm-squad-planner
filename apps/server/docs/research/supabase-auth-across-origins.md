# Supabase auth across separate origins — findings

Research for [[Server Issues/server-half/issues/02-supabase-auth-across-origins]].
Consumed by [[Server Issues/server-half/issues/06-cross-origin-session-model]].

**Researched:** 2026-11-07. **Sources:** Supabase's own documentation and the
published source of its client libraries, plus MDN for the web-platform cookie
and CORS rules that Supabase's docs do not cover.

**Facts and citations, not a recommendation.** Where the documentation supports
two viable approaches, both are laid out with their costs. Sections marked
**GAP** are places the documentation does not answer the question; they are
recorded as gaps rather than guessed at.

**Topology this is about:** a SvelteKit browser client on origin A, an API
deployment on origin B, and a Supabase project on origin C
(`https://<ref>.supabase.co`). Three origins, not two.

---

## 0. Library versions, and what is version-sensitive

Checked against the npm registry on 2026-11-07:

| Package | `latest` | Published | Notes |
|---|---|---|---|
| `@supabase/supabase-js` | **2.119.0** | 2026-11-04 | `next` tag carries `3.0.0-next.29`; `beta` carries `2.112.0-beta.0` |
| `@supabase/auth-js` | **2.119.0** | — | the auth engine inside supabase-js |
| `@supabase/ssr` | **0.12.7** | 2026-09-08 | still pre-1.0 |

Things to treat as unstable:

- **`@supabase/ssr` is pre-1.0 and the docs call it beta.** The server-side auth
  overview page describes the package as "currently in beta"
  ([Server-Side Rendering](https://supabase.com/docs/guides/auth/server-side)).
  Its cookie API has already churned once: `dist/main/types.d.ts` in 0.12.7
  still exports `CookieMethodsBrowserDeprecated` and
  `CookieMethodsServerDeprecated` (`get`/`set`/`remove`) alongside the current
  `getAll`/`setAll`.
- **A v3 of supabase-js is in prerelease.** Anything decided against 2.x should
  be re-checked before it ships.
- **The `setAll` signature gained a second argument.** In 0.12.7 it is
  `setAll(cookiesToSet, headers)` — older examples pass only one argument. See
  §4.
- **API key naming is mid-migration, with a deadline inside the project's
  likely build window.** `sb_publishable_…` / `sb_secret_…` replace
  `anon` / `service_role`, and Supabase is "phasing out `anon` and
  `service_role` by the end of 2026"
  ([API keys](https://supabase.com/docs/guides/api/api-keys)). Today is
  2026-11-07, so new work should use the new names.
- **`encode: "tokens-only"` is marked `@experimental`** in
  `@supabase/ssr` 0.12.7's own type definitions. Do not build on it.
- **The CORS guidance for Edge Functions changed at supabase-js 2.95.0** — see
  §6.

I could not establish a "last updated" date for any Supabase documentation page;
the pages do not carry one. Currency is therefore asserted only for the library
versions above, which are dated, and for quotes, which are from today's fetch.

---

## 1. How a browser client holds a Supabase session

There are exactly two storage models in the first-party libraries.

### 1a. Default: tokens client-side, in local storage

`createClient` from `@supabase/supabase-js` persists the session client-side.
The session is an access-token JWT plus a refresh token
([Sessions](https://supabase.com/docs/guides/auth/sessions)). Relevant options
([JS reference — initializing](https://supabase.com/docs/reference/javascript/initializing)):

- `auth.persistSession` — "When `true`, saves the user session to local storage."
- `auth.autoRefreshToken` — "When `true`, refreshes the token before it expires."
- `auth.detectSessionInUrl` — "When `true`, detects OAuth grants in the URL and
  signs the user in."
- `auth.storage` — a custom adapter with `getItem`/`setItem`/`removeItem`.

The default storage key is computed in `supabase-js` 2.119.0
(`package/dist/index.cjs`):

```js
const defaultStorageKey = `sb-${baseUrl.hostname.split(".")[0]}-auth-token`;
```

i.e. `sb-<project-ref>-auth-token`.

The Sessions page is explicit that this is the default: "By default, the
Supabase JavaScript clients store tokens client-side." It notes that cookies
are an alternative, but frames them as a server-rendering feature: with cookies,
"only your server will be able to read and refresh the session of the user."

### 1b. Cookie storage, via `@supabase/ssr`

`@supabase/ssr` exists to move the session "to store the user session in
cookies instead of local storage"
([Server-Side Rendering](https://supabase.com/docs/guides/auth/server-side)).

- `createBrowserClient(url, key)` — singleton; takes no `cookies` argument in
  the documented examples. In 0.12.7's `createBrowserClient.js` it hard-sets
  `flowType: "pkce"` and installs its own cookie `storage`, and it **warns and
  ignores** a supplied `auth.storage`:

  > `@supabase/ssr: createBrowserClient always manages the session via cookies,
  > so the \`auth.storage\` option you passed is ignored. If you don't need the
  > session to be readable on the server, use @supabase/supabase-js's
  > createClient directly with your own \`storage\` instead.`

  That warning text is itself a useful signal: the library's own authors name
  "session not readable on the server" as the case for plain `createClient`.
- `createServerClient(url, key, { cookies: { getAll, setAll } })` — per the
  docs, "Create a new server client for each request, because it needs that
  request's cookies"
  ([Creating a client](https://supabase.com/docs/guides/auth/server-side/creating-a-client)).

**Cookie defaults, from `@supabase/ssr` 0.12.7 `dist/main/utils/constants.js`:**

```js
exports.DEFAULT_COOKIE_OPTIONS = {
    path: "/",
    sameSite: "lax",
    httpOnly: false,
    maxAge: 400 * 24 * 60 * 60,
};
```

Four facts follow directly, and all four matter for this ticket:

1. **`sameSite: "lax"`** by default.
2. **`httpOnly: false`** by default — deliberately. The advanced guide's FAQ
   "How do I make the cookies HttpOnly?" answers that it is not necessary,
   because the browser needs the refresh token to keep its session active
   ([Advanced guide](https://supabase.com/docs/guides/auth/server-side/advanced-guide)).
   **This is load-bearing for ticket 06:** the cookie approach does *not* buy
   an HttpOnly session. The tokens are JS-readable in both models.
3. **No `domain` attribute** is set, so the cookie defaults to host-only.
   Sharing it with another host requires explicitly setting `domain`.
4. **`maxAge` of 400 days**, with a source comment pointing at Chrome's
   400-day cookie lifetime cap.

Cookie values are chunked: `dist/main/utils/chunker.js` sets
`MAX_CHUNK_SIZE = 3180` and names chunks `<key>.0`, `<key>.1`, …; values may
carry a `base64-` prefix (`dist/main/cookies.js`). PKCE code verifiers are
stored in cookies too, under `<storageKey>-code-verifier`,
`<storageKey>-flow-<flowId>-code-verifier`, and an index at
`<storageKey>-flows-code-verifier` (`dist/main/cookies.js`).

### 1c. What the web platform does to a cookie crossing origins

Supabase's docs do not cover this; MDN and the cookie spec do. The distinction
that decides the question is **same-site vs same-origin** — `SameSite` keys off
the registrable domain, not the origin.

- **`SameSite=Lax`** sends the cookie cross-site only if the request "is a
  top-level navigation" *and* "uses a safe method"; MDN states this
  "excludes `fetch()` requests"
  ([Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)).
  So a `fetch()` from the client to a **different-site** API sends no Lax
  cookie at all. The `@supabase/ssr` default is unusable in that case.
- **`SameSite=None`** — "Send the cookie with both cross-site and same-site
  requests. The `Secure` attribute must also be set when using this value."
- **`Domain` cannot cross registrable domains.** "The value must be the domain
  of the server that sends the `Set-Cookie` response header, or a parent domain
  of that server's domain… Cookies that break these rules are ignored."
  `api.example.com` may set `Domain=example.com`; it may not set
  `Domain=other.example.com` or anything under a different registrable domain.
- **Credentialed CORS has hard requirements**
  ([CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)). The
  server "**must not** specify the `*` wildcard for the
  `Access-Control-Allow-Origin` response-header value, but must instead specify
  an explicit origin"; the response "must specify
  `Access-Control-Allow-Credentials: true`"; and the browser must opt in with
  `credentials: "include"`. Preflight responses "must never include
  credentials" but must carry
  `Access-Control-Allow-Credentials: true`.
- **Third-party cookie policy overrides all of it.** "When making credentialed
  requests to a different domain, third-party cookie policies will still apply.
  The policy is always enforced regardless of any setup on the server and the
  client." MDN adds that these policies "may prevent third-party cookies being
  sent in requests, effectively stopping a site from making credentialed
  requests even if permitted by the third-party server," and that "The default
  policy differs between browsers."

**The consequence for ticket 06**, stated plainly:

- If the client and the API end up on **subdomains of one registrable domain**
  (`app.example.com` and `api.example.com`), they are *different origins but the
  same site*. `SameSite=Lax` cookies are sent on `fetch()`, no `SameSite=None`
  is needed, and third-party cookie policy does not apply. What is still
  required: a `domain` on the cookie (the `@supabase/ssr` default sets none), and
  credentialed CORS on the API (exact origin, `Allow-Credentials: true`,
  `credentials: 'include'`). Cost: `Domain=example.com` exposes the session
  cookie to every subdomain of `example.com`.
- If they end up on **different registrable domains**, the session cookie is a
  third-party cookie. `SameSite=None; Secure` is mandatory, and even then
  browser third-party cookie policy can block it "regardless of any setup on the
  server and the client." Cookies are not a reliable mechanism in that case.

This makes the session model **downstream of ticket 15 (the domain layout)**,
which the map already notes "gates the session model." The research confirms the
mechanism by which it gates it.

### 1d. The one cross-origin topology Supabase does document: bearer tokens

The project itself accepts a bearer token:

> "Your Supabase project accepts a JWT in the `Authorization: Bearer <jwt>`
> header." ([JWTs](https://supabase.com/docs/guides/auth/jwts))

Edge Functions are the documented split-origin case — a browser on the app's
origin calling a function on `*.supabase.co`:

> "When a signed-in user calls a function, the request carries the user's
> session JWT on the `Authorization` header."
> ([Securing Edge Functions](https://supabase.com/docs/guides/functions/auth))

And the CORS template for that case uses a wildcard origin and **no
credentials** ([CORS](https://supabase.com/docs/guides/functions/cors)):

- `'Access-Control-Allow-Origin': '*',`
- `'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage',`
- `'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',`

So where Supabase's own documentation describes a browser talking to an API on a
different origin, the mechanism is a **bearer token in the `Authorization`
header, not a cookie**. There is no cookie in that flow and the CORS config is
uncredentialed.

**Answer to "cookies or bearer tokens?":** bearer tokens are the documented
cross-origin path. Cookies are documented only for same-deployment SSR.
Cookies remain *viable* cross-origin, but only under the same-site condition in
§1c, and the docs give no guidance on doing it.

---

## 2. How a session reaches Postgres so RLS evaluates against the user

### 2a. The mechanism

Postgres-side, from
[Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security):

- "Supabase maps every request to one of the roles" — `anon` for an
  unauthenticated request, `authenticated` for a signed-in one.
- "`auth.uid()` returns the ID of the user making the request." With no
  authenticated user it returns `null`, and because `null = user_id` is never
  true, a policy written as `auth.uid() = user_id` **silently denies**. The page
  recommends an explicit `IS NOT NULL` check.
- "`auth.jwt()` … Returns the JWT of the user making the request." Use
  `raw_app_meta_data` for authorization data (server-only); never
  `raw_user_meta_data` (user-editable). A JWT "can also be stale until it's
  refreshed."
- **Grants are checked before policies.** A missing grant fails with `42501`
  first, "including for `service_role`."

From [JWTs](https://supabase.com/docs/guides/auth/jwts), the claims that drive
this are `sub` ("the unique ID of the user represented by the token") and
`role` ("The Postgres role to use when applying Row Level Security policies").

**The `role` claim must say `authenticated`.** The third-party auth guides state
it directly: "Set `role` to `authenticated` for signed-in users." Without it,
requests run as `anon`
([Custom OIDC provider](https://supabase.com/docs/guides/auth/third-party/custom-oidc)).
Relevant only if a token is ever minted outside Supabase Auth; Supabase Auth
sets it.

**The user token wins over the API key.** The RLS page states that a request
carrying a user access token "runs under the RLS policies of that signed-in
user" even when the client was initialized with a secret key. The troubleshooting
KB says the same from the other direction: in SSR setups the user session
overrides the `apikey` placed in the `Authorization` header by `createClient`,
and recommends a **separate** client for service-role work
([KB: service role key client getting RLS errors](https://supabase.com/kb/troubleshooting/why-is-my-service-role-key-client-getting-rls-errors-or-not-returning-data-7_1K9z)).

### 2b. The library surface for a server acting as a given user

Four documented options, with their costs.

**(i) `@supabase/ssr` `createServerClient` with cookies.** The session is read
from the request's cookies and the library attaches the access token. A new
client per request. Documented for in-deployment SSR. Requires the cookie to
actually arrive — see §1c.

**(ii) `supabase.auth.setSession({ access_token, refresh_token })`** on a
per-request client
([auth.setSession](https://supabase.com/docs/reference/javascript/auth-setsession)).
"Sets the session data from the current session." The parameter "minimally
contains an access token and refresh token." "If the current session is expired,
`setSession` will take care of refreshing it to obtain a new session," and "If
the refresh token or access token in the current session is invalid, an error
will be thrown."

**Cost / GAP:** the reference page "has no notes on server-side use or on
passing tokens from a client." It documents the call but not this use of it. It
also requires the server to possess the **refresh token**, not just the access
token — which, if the client only sends a bearer access token, it does not have.
A `setSession` call with a placeholder refresh token is not a documented pattern.

**(iii) The `accessToken` option on `createClient`.** Documented form
([Custom OIDC provider](https://supabase.com/docs/guides/auth/third-party/custom-oidc)):

```typescript
const supabase = createClient(
  'https://<supabase-project>.supabase.co',
  'SUPABASE_PUBLISHABLE_KEY',
  {
    accessToken: async () => {
      return getAccessTokenFromYourProvider()
    },
  }
)
```

The JWTs page calls this the recommended route for a custom or third-party JWT.

**Cost, from the source, not the docs:** setting `accessToken` **disables
`supabase.auth` entirely**. `SupabaseClient.ts` replaces `auth` with a Proxy
whose `get` trap throws:

```ts
throw new Error(
  `@supabase/supabase-js: Supabase Client is configured with the accessToken option, accessing supabase.auth.${String(
    prop
  )} is not possible`
)
```

Token resolution falls through to the publishable key when the callback returns
nothing:

```ts
private async _getAccessToken() {
  return (await this._getSessionToken()) ?? this.supabaseKey
}
```

So a client built this way can query under the user's RLS but cannot call
`getUser()`, `getClaims()`, `signOut()` or anything else on `auth`. Verification
would need a second client, or a standalone JWT library. The error fires on
property access, not construction, so it will surface at runtime rather than at
build time.

**(iv) Manual `global.headers.Authorization` — explicitly deprecated advice.**
The JWTs page:

> "In the past there was a recommendation to set custom headers on the Supabase
> client with the `Authorization` header including your custom JWT."
>
> "This is no longer recommended as it's less flexible and causes confusion when
> combined with a user session from Supabase Auth."

This is the single most important version-sensitive finding in this document:
the pattern that most existing material (and most model priors) will suggest for
exactly this topology is the one Supabase now advises against. Note the stated
reason is flexibility and confusion with a Supabase Auth session — it is not
described as insecure or non-functional.

**(v) For reference — how Supabase does it in its own split-origin product.**
Edge Functions wrap it
([Securing Edge Functions](https://supabase.com/docs/guides/functions/auth)):

```ts
fetch: withSupabase({ auth: 'user' }, async (_req, ctx) => {
```

```ts
const { supabase, supabaseAdmin, userClaims, jwtClaims, authMode } = ctx
```

where `ctx.supabase` is "RLS-scoped to the authenticated user" and
`ctx.supabaseAdmin` "bypasses RLS (service role)". Platform-side,
"The default is `verify_jwt = true`, so the platform validates the JWT before
your handler runs"; turning it off makes `withSupabase` the only verification.

**GAP — the central one.** `withSupabase` is Edge-Functions-only. Supabase
documents no equivalent helper for *your own* server, on *your own* origin,
receiving a bearer access token and producing an RLS-scoped client. The
server-side auth guides cover Next.js, SvelteKit, Remix, Express, Nuxt, Hono and
TanStack Start, and all of them assume the session arrives in cookies on the
same deployment. For a bearer-token API on a separate origin, the available
first-party building blocks are (ii) and (iii) above, neither of which is
documented for that use. Any such design is an extrapolation from documented
primitives, not a documented pattern. **Ticket 06 should know it is choosing
without a blessed path.**

### 2c. Verifying the token server-side

- **Never trust `getSession()` on the server.** From the Next.js guide
  ([Next.js server-side auth](https://supabase.com/docs/guides/auth/server-side/nextjs)):
  "*Never* trust `supabase.auth.getSession()` inside server code such as Proxy."
  "It reads the session out of the cookie without revalidating it." "The session
  is loaded directly from local storage and isn't re-validated against the Auth
  server," so "don't rely on the user object it returns for authorization
  decisions."
- **Forgeability is called out explicitly:** "Anyone can forge the session
  cookie, so trusting it without verification lets an attacker render another
  user's page." And: "Skipping the check inside the server function exposes
  private data to unauthenticated users."
  ([Creating a client](https://supabase.com/docs/guides/auth/server-side/creating-a-client))
- **Use `getClaims()` or `getUser()`.** "Always use `supabase.auth.getClaims()`
  to protect pages and user data." "`getClaims()` verifies the token's signature
  on every call." But it "can't catch a session that was revoked while its token
  is still unexpired" — for that, `getUser()`, which hits the Auth server
  ([Advanced guide](https://supabase.com/docs/guides/auth/server-side/advanced-guide)).
- **Signing keys.** Public keys live at `/auth/v1/.well-known/jwks.json`, and
  "this endpoint does not return any keys if you are not using asymmetric JWT
  signing keys." The edge caches the JWKS response for 10 minutes; the docs
  recommend waiting at least 20 minutes after adding a standby key or revoking
  one. For the shared HS256 secret the docs "strongly recommend against"
  verifying locally, suggesting either a call to `/auth/v1/user` or a move to
  asymmetric keys ([JWTs](https://supabase.com/docs/guides/auth/jwts)).
  `getClaims()` "is meant to be used only with JWTs issued by Supabase Auth."

  **Implication:** an API on its own origin that wants to verify tokens locally
  should be on asymmetric signing keys. This is a provisioning choice for
  ticket 01.

---

## 3. The service-role / secret key

**What it bypasses** ([API keys](https://supabase.com/docs/guides/api/api-keys)):

- It has the `BYPASSRLS` attribute. A secret key "bypasses every Row Level
  Security policy you have."
- "Policies never apply to a secret key, because `service_role` has the
  `BYPASSRLS` attribute." Writing `service_role` into a policy therefore does
  nothing.
- Table **grants** are still enforced ahead of policies: "A missing grant
  returns a permission error, including for `service_role`."

**What the docs prohibit:**

- "Never put one in a browser, a shipped application, or source control." A
  browser is named explicitly, "even on `localhost`."
- Supabase actively blocks it: "A secret key doesn't work in a browser." The
  platform matches on `User-Agent` and returns "HTTP 401 Unauthorized."
- "A secret key in frontend code is exposed to anyone who opens the browser."
  "Keep credentials in Edge Function secrets or Supabase Vault, never in client
  code."
  ([The Supabase way to build](https://supabase.com/docs/guides/getting-started/the-supabase-way-to-build))

**What the docs say about using it to serve a user request — an honest nuance.**
There is **no documented absolute prohibition.** The guidance is conditional:

- "The secret (`service_role`) key bypasses RLS, so keep it server-side and
  enforce authorization there yourself."
  ([The Supabase way to build](https://supabase.com/docs/guides/getting-started/the-supabase-way-to-build))
- "Use a publishable key in the browser and a secret key only on the server."
- The API keys page says secret keys belong in servers that run their own
  authorization checks, and in admin tools that check authorization first. It
  contains **no** explicit warning against using one to serve an end-user
  request.
- The nearest thing to a concrete warning is the Edge Functions guide:
  "`ctx.supabaseAdmin` bypasses Row Level Security, so filter by the caller's
  ID" — a handler querying a shared table through the admin client without
  filtering returns every user's rows
  ([Securing Edge Functions](https://supabase.com/docs/guides/functions/auth)).
- On RLS as the backstop: "An RLS policy can't be forgotten, because the
  database applies it to every request" — which is precisely the property a
  service-role query gives up.

**So:** the design note's rule ("a service-role credential … is never used to
serve a user request") is **stricter than Supabase's documented guidance**,
which permits it provided the server does its own authorization. The note's rule
is defensible and matches the spirit of the RLS caution, but ticket 06 should
record it as the project's own call, not as a documented requirement.

---

## 4. Access-token lifetime, refresh, and who holds the refresh token

### 4a. Lifetimes ([Sessions](https://supabase.com/docs/guides/auth/sessions))

- Access tokens are "designed to be short lived, usually between 5 minutes and
  1 hour." Default **1 hour**; under 5 minutes is discouraged.
- Each access token carries a `session_id` claim, a UUID matching a row in
  `auth.sessions`.
- Refresh tokens "never expire but can only be used once." Each exchange yields
  a new access + refresh pair.
- A **reuse interval** tolerates repeated use of one refresh token: "By default
  this is 10 seconds," intended for server-side rendering and small
  serialization bugs. A reused token is also accepted when it is the parent of
  the active token, so a client can recover from a lost response.
- Any other reuse is treated as theft: "the whole session is regarded as
  terminated and all refresh tokens belonging to it are marked as revoked."
- A session has no default expiry. It ends on sign-out, password change,
  inactivity timeout, maximum lifetime, or sign-in elsewhere under
  single-session.

**Client refresh timings**, from `@supabase/auth-js` 2.119.0
`dist/main/lib/constants.js`:

```js
AUTO_REFRESH_TICK_DURATION_MS = 30 * 1000;
AUTO_REFRESH_TICK_THRESHOLD = 3;
EXPIRY_MARGIN_MS = AUTO_REFRESH_TICK_THRESHOLD * AUTO_REFRESH_TICK_DURATION_MS; // 90_000
REFRESH_FAILURE_COOLDOWN_MS = 2 * AUTO_REFRESH_TICK_DURATION_MS;               // 60_000
```

So an auto-refreshing client ticks every 30 s and refreshes about 90 s before
expiry, with a 60 s cooldown after a failure.

### 4b. Who holds the refresh token, and where refresh happens

This is the question the two approaches answer differently.

- **Bearer-token model.** The browser holds both tokens (local storage) and is
  the only refresher. The API never sees a refresh token and never refreshes;
  it only verifies an access token. **One refresher, no race.**
- **Cookie model.** The cookie is **not** HttpOnly (§1b), so both the browser
  and the server can read and refresh. The advanced guide confirms this is
  intentional: both tokens "are meant to be passed to different parts of your
  app, and the browser needs the refresh token to keep its session active."
  **Two refreshers, and a documented class of bug.**

The documented failure mode, from the FAQ "My server is getting invalid refresh
token errors. What's going on?"
([Advanced guide](https://supabase.com/docs/guides/auth/server-side/advanced-guide)):
the refresh token the browser sends to the server is probably stale. Register
`onAuthStateChange` early; if it happens on the server, defer rendering to the
browser, where the client library holds a current token. A common cause is
calling `signOut()` without a scope — it **defaults to global**, revoking the
user's refresh token everywhere; pass `{ scope: 'local' }` to end only the
current session.

Note how that interacts with the single-use rule and the 10-second reuse
interval: the server and the browser each refreshing with the same token outside
that window terminates the whole session and revokes every refresh token on it.
Any cookie-based cross-origin design has to decide which side refreshes.

### 4c. Operational constraints that come with cookie refresh

From `@supabase/ssr` 0.12.7's own `types.d.ts` doc comments on `setAll` —
primary, and more specific than the prose docs:

- **Call an auth method early.** "Call `await supabase.auth.getClaims()` (or
  `getSession()`/`getUser()`) early in your request handler — before any
  response is generated. If a token refresh completes after the HTTP response
  has already been committed, the updated session cannot be written here and
  will be lost, causing the next request to refresh again."
- **Responses that set auth cookies must not be cached.** "Responses that set
  auth cookies must not be cached by CDNs or reverse proxies, otherwise one
  user's session token can be served to a different user." The library passes:
  `Cache-Control: private, no-cache, no-store, must-revalidate, max-age=0`,
  `Expires: 0`, `Pragma: no-cache`.
- **The headers come only once per client.** "For a server client, the cache
  headers are delivered only with the first cookie write. A new server client
  must be created for each request; reusing one across requests would leave
  later responses without the required cache headers."
- **Never share a client between requests** — directly relevant, since the map
  targets Vercel. From the FAQ "Vercel Fluid compute (in-memory client
  sharing)": Fluid compute "can keep server instances warm and reuse them across
  requests," and a module-scope client "may be reused across requests from
  different users, causing one user's session to leak into another user's
  request." The guidance: "Always initialize the Supabase client inside the
  request handler, not at module level." "Do not store the client or any
  user-specific state in a variable that persists between requests."

  This applies to the bearer-token model too — any per-request client carrying a
  user token must be constructed per request.

- **`Max-Age` should not be shortened.** "No. `Max-Age` and `Expires` only
  control whether the browser sends the cookie," and the refresh token
  represents a long-lived session, so shortening them mainly degrades the
  experience.

---

## 5. Auth configuration for two deployments

From [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls):

- **Site URL** "defines the default redirect URL when no `redirectTo` is
  specified in the code," and the setting "is critical for email confirmations
  and password resets." On Vercel/Netlify, set `SITE_URL` to the official site
  URL.
- **Redirect allow list.** Every URL you redirect to must be on it; `redirectTo`
  "should match the Redirect URLs list configuration." Web3 sign-in is checked
  against it too.
- **Wildcards.** `*` matches "any sequence of non-separator characters"; `**`
  matches "any sequence of characters"; `?` matches "any single non-separator
  character"; `.` and `/` are separators. So `http://localhost:3000/*` matches
  `/foo` but not `/foo/bar` or `/foo/`. The docs recommend an exact redirect
  path in production rather than `**`.
- **Preview deployments.** For Vercel, add `http://localhost:3000/**` and
  `https://*-<team-or-account-slug>.vercel.app/**`.

**What follows for two deployments.** Site URL and the redirect allow list are
**single-valued project settings keyed to wherever the auth flow completes in the
browser.** Since the client is the browser-facing deployment and PKCE's code
verifier is held in the browser (in `@supabase/ssr`, in a cookie on the client's
own origin — §1b), all of these must point at the **client origin**, not the API
origin. The verification, password-reset and magic-link emails all land on the
client. The API origin needs no entry in the redirect allow list, because no
redirect targets it.

PKCE coverage ([Advanced guide](https://supabase.com/docs/guides/auth/server-side/advanced-guide)):
"At present, PKCE is supported on the Magic Link, OAuth, Sign Up, and Password
Recovery routes."

**GAP — "allowed origins".** The ticket asks about an allowed-origins setting.
I found no documented CORS or origin allow-list setting for a Supabase project's
own API. Supabase's API is designed to be called from browsers on arbitrary
origins; the Edge Functions CORS template ships
`Access-Control-Allow-Origin: '*'`. The only origin allow-list documented is the
redirect URL list, and that governs redirects, not CORS. **CORS between the
client origin and the API origin is entirely the application's own concern and
is not covered anywhere in Supabase's documentation.** If a cookie-based model is
chosen, that CORS config must be credentialed — exact origin, no wildcard,
`Access-Control-Allow-Credentials: true` (§1c).

Also undocumented: anything about restricting which origins may present the
publishable key. The publishable key is assumed public — "Anyone can read it, so
it only reaches what Row Level Security allows."

---

## 6. Documented guidance on this exact topology

**GAP.** There is none. Specifically:

- Every framework guide under
  [Server-Side Rendering](https://supabase.com/docs/guides/auth/server-side) —
  Next.js, SvelteKit, Remix, Express, Nuxt, Hono, TanStack Start — assumes the
  browser and the server routes are one deployment on one origin, with the
  session in cookies on that origin.
- The one documented split-origin case is Edge Functions, and it uses bearer
  tokens with wildcard, uncredentialed CORS (§1d) — plus a wrapper,
  `withSupabase`, that is not available outside the Edge runtime.
- The third-party auth guides (Clerk, Auth0, Firebase, WorkOS, custom OIDC)
  describe a *different* problem — a non-Supabase issuer — and the `accessToken`
  option they document carries the cost in §2b(iii).
- The CORS guidance for functions changed at supabase-js **2.95.0**: the current
  recommendation is `import { corsHeaders } from 'npm:@supabase/supabase-js@^2/cors'`
  rather than hardcoded headers, and functions deployed with an SDK older than
  **2.112.3** need a redeploy before browsers can send trace-context headers
  ([CORS](https://supabase.com/docs/guides/functions/cors)). Noted as evidence
  that this area churns; not directly applicable if no Edge Functions are used.

**One piece of adjacent guidance worth surfacing**, because it bears on the
design note's API-layer decision rather than on auth. From
[The Supabase way to build](https://supabase.com/docs/guides/getting-started/the-supabase-way-to-build):
"Avoid hand-writing a REST server that only forwards create, read, update, and
delete calls to the database." "Put your effort into the schema instead." "For
logic that's really about your data, prefer a Postgres function, closer to the
data and easier to secure." The page neither recommends nor rejects a separate
backend in general. This is Supabase's house style, not a constraint — and the
design note gives three independent reasons for the API layer that this guidance
does not address (provider replaceability, one home for validation, the offline
roadmap item). Recorded for completeness, not as a challenge to a settled
decision.

---

## 7. The two viable approaches, with their costs

Both are supportable from the documentation. Neither is documented *for this
topology*. Ticket 06 decides.

### A. Cookie-based session, shared across a common parent domain

Client on `app.example.com`, API on `api.example.com`, cookie set with
`Domain=example.com`. `@supabase/ssr` on both sides.

**Why it works:** the two origins are the same *site*, so the
`sameSite: "lax"` default still sends the cookie on `fetch()`, and third-party
cookie policy does not apply (§1c). This is the closest thing to the documented
SSR path.

**Costs:**
- Hard dependency on ticket 15 delivering a shared registrable domain. If the
  client and API land on different registrable domains — including the
  `*.vercel.app` defaults, where two Vercel projects get different hosts under a
  shared public suffix — this approach does not work reliably.
- `Domain=example.com` exposes the session cookie to every subdomain.
- The `@supabase/ssr` default sets no `domain`, so this is a deliberate
  override of library defaults.
- Credentialed CORS required on the API: exact origin, `Allow-Credentials: true`,
  `credentials: 'include'`, and a preflight that answers correctly (§1c).
- **Two refreshers.** Both browser and server can read and refresh the
  non-HttpOnly cookie; the single-use refresh token plus 10-second reuse window
  makes this a documented source of "invalid refresh token" session termination
  (§4b). A refresh owner must be chosen.
- Caching discipline on every response that may write auth cookies, including a
  per-request client with no module-scope reuse (§4c).
- `@supabase/ssr` is pre-1.0 and documented as beta.
- No HttpOnly benefit — the tokens are JS-readable either way.

### B. Bearer access token, held by the browser, sent on each API call

Plain `createClient` in the browser (no `@supabase/ssr`), session in local
storage, `Authorization: Bearer <access_token>` on each call to the API. The API
verifies and queries under the user's RLS.

**Why it works:** it is the model Supabase documents for its own cross-origin
product, Edge Functions (§1d), and the project "accepts a JWT in the
`Authorization: Bearer <jwt>` header."

**Costs:**
- **The server-side half is the gap.** Supabase documents no first-party helper
  for turning a bare access token into an RLS-scoped client outside the Edge
  runtime. The options are `setSession` (needs a refresh token the API does not
  have, and is undocumented for this use) or the `accessToken` option (which
  makes `supabase.auth` throw, §2b(iii)). Verification would use `getClaims()`
  on a separate client, or a standalone JWT library against the JWKS endpoint.
- The pattern that looks most natural — a manual `Authorization` header on the
  server client — is the one the docs now advise against (§2b(iv)).
- Favours **asymmetric JWT signing keys** so the API can verify locally without
  a round trip to `/auth/v1/user`; the docs "strongly recommend against" HS256
  local verification. A provisioning choice for ticket 01.
- `getClaims()` alone "can't catch a session that was revoked while its token is
  still unexpired." Catching revocation needs `getUser()` and a network call per
  request. With a 1-hour default access token, the revocation window is up to an
  hour — relevant to "signing out returns the browser to local mode" and to
  account deletion.
- No cookie machinery, no CORS credentials, no caching hazard, **one refresher**
  (the browser), and no dependency on the domain layout.

### Unchanged by the choice

- RLS policies, written against `auth.uid()` with an explicit `IS NOT NULL`
  guard, and targeted `TO authenticated` (§2a).
- Table grants must exist independently of policies (§2a).
- Site URL and the redirect allow list point at the **client** origin (§5).
- A new Supabase client per request, never at module scope (§4c).
- Never `getSession()` for an authorization decision on the server (§2c).
- Secret key server-side only; if used, the server does its own filtering (§3).

---

## Open questions the documentation does not answer

1. **No documented pattern for a non-Edge API on its own origin acting as the
   user from a bearer token.** §2b. The decision is an extrapolation either way.
2. **Whether `setSession` is a supported way to scope a server client**, and
   what to do when only an access token is available. The reference page does
   not address server-side use at all.
3. **Whether `accessToken` is intended for Supabase Auth's own tokens** or only
   third-party ones. The guides only ever show third-party issuers, and the
   `supabase.auth` Proxy suggests it is designed for clients that do not use
   Supabase Auth.
4. **No origin/CORS allow-list** for a Supabase project. §5.
5. **Which side should refresh** in a cookie model with two refreshers. The FAQ
   describes the failure and workarounds but states no rule.
6. **Documentation currency cannot be confirmed.** Supabase's doc pages carry no
   last-updated date. Library versions in §0 are dated from the npm registry and
   are current as of 2026-11-07; the prose may lag the libraries, and in at least
   one place demonstrably does (the deprecated `Authorization`-header advice is
   still what most third-party material shows).

---

## Sources

All fetched 2026-11-07.

- [Sessions](https://supabase.com/docs/guides/auth/sessions)
- [Server-Side Rendering](https://supabase.com/docs/guides/auth/server-side)
- [Creating a Supabase client for SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client)
- [Advanced guide (SSR)](https://supabase.com/docs/guides/auth/server-side/advanced-guide)
- [Next.js server-side auth](https://supabase.com/docs/guides/auth/server-side/nextjs)
- [JSON Web Tokens (JWT)](https://supabase.com/docs/guides/auth/jwts)
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [API keys](https://supabase.com/docs/guides/api/api-keys)
- [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
- [Custom OIDC provider (the `accessToken` option)](https://supabase.com/docs/guides/auth/third-party/custom-oidc)
- [Securing Edge Functions](https://supabase.com/docs/guides/functions/auth)
- [Edge Functions CORS](https://supabase.com/docs/guides/functions/cors)
- [OAuth server — token security and RLS](https://supabase.com/docs/guides/auth/oauth-server/token-security)
- [The Supabase way to build](https://supabase.com/docs/guides/getting-started/the-supabase-way-to-build)
- [KB: why is my service role key client getting RLS errors](https://supabase.com/kb/troubleshooting/why-is-my-service-role-key-client-getting-rls-errors-or-not-returning-data-7_1K9z)
- [JS reference — initializing](https://supabase.com/docs/reference/javascript/initializing)
- [JS reference — auth.setSession](https://supabase.com/docs/reference/javascript/auth-setsession)

Library source, read from the published npm tarballs:

- `@supabase/ssr` 0.12.7 — `dist/main/utils/constants.js`,
  `dist/main/utils/chunker.js`, `dist/main/cookies.js`,
  `dist/main/createBrowserClient.js`, `dist/main/createServerClient.js`,
  `dist/main/types.d.ts`
- `@supabase/auth-js` 2.119.0 — `dist/main/lib/constants.js`
- `@supabase/supabase-js` 2.119.0 — `dist/index.cjs`
- `supabase/supabase-js` `master` — `packages/core/supabase-js/src/SupabaseClient.ts`

Web platform (MDN, for the rules Supabase's docs do not cover):

- [Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)
- [Cross-Origin Resource Sharing (CORS)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
