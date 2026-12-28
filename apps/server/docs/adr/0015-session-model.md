# ADR 0015 — The session model: an in-memory bearer, verified per environment, behind an exact CORS allowlist

Status: Accepted
Date: 2026-11-11
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/06-cross-origin-session-model.md`
Builds on: ADR 0005 (domain layout), ADR 0009 (endpoint surface and request
path), ADR 0011 (`/v1/wake`), ADR 0013 (the Worker route), ADR 0014 (Kinde).
**Amends ADR 0009**: see *Amendments*.

## Context

The client is a static SPA on the apex. The API is on `api.<domain>`. They are
cross-origin but same-site in every environment with real auth (ADR 0005).
ADR 0014 settled the biggest question here. Identity is Kinde, the SPA uses
PKCE through `@kinde-oss/kinde-auth-pkce-js`, and the API receives an RS256
`Authorization: Bearer` and **sets no cookie**. So this is a bearer model, and
the API's CORS needs no credentials.

ADR 0014 left five things open: where the SPA keeps the token, the token
lifetimes, `iss`/`aud` and clock skew per environment, how a `401` and a
refresh interact with the cold start and `/v1/wake`, and the CORS policy itself.
ADR 0009 section 7 gives step 1 of the request path (CORS) to this ADR.

Out of scope here, and owned by ticket 08 (RLS policies and the service-role
boundary): how the authenticated `users.id` reaches Postgres per transaction,
the privileged-credential boundary, and the rule that no database client or
connection state is held across requests.

## Decision

### 1. Token storage: memory in production, a gated fallback elsewhere

- **Production:** the access token is held **in memory only**, never in
  `localStorage` or `sessionStorage`. Kinde's refresh token lives in Kinde's
  httpOnly cookie on `auth.<domain>`, which is same-site with the apex. A reload
  is survived by the SDK's silent refresh against that cookie. Our code never
  reads or writes it.
- **Staging and local dev, only if they run on the `*.kinde.com` subdomain**
  (ADR 0014 open item 2, since resolved: they don't, so this fallback is
  unused): the SDK's `is_dangerously_use_local_storage` is
  enabled. Otherwise the refresh cookie is third-party, Safari ITP blocks it,
  and every reload signs the user out. The flag comes from **build-time
  environment config**, and a production build cannot set it. The XSS exposure
  is accepted because that user pool holds only test accounts. If the
  development environment gets a custom domain, the flag stays off everywhere.
- **Rejected:** persisting the access token in `sessionStorage` to survive
  reloads. Silent refresh already does that, and storage only adds exposure.

### 2. Lifetimes

- **Access token: 15 minutes (900 s), in every Kinde environment**, down from
  Kinde's 24-hour default. Deletion doesn't depend on this figure, because ADR
  0014's outbox check gives a deleted subject an immediate `401`. What it bounds
  is how long a stolen or revoked-session token stays useful.
- **Refresh token: 30 days (2,592,000 s), in every Kinde environment, sliding as
  it's used**, up from Kinde's 15-day default. This is how long "stay signed in"
  lasts.
- **Rejected: 5 minutes.** Three times the refreshes for little gain, since the
  outbox already covers deletion.

### 3. Verification per environment

The API checks every request except `/v1/wake` (ADR 0009 section 7, step 3):

- **Signature: RS256 only.** Any other `alg`, `none` included, is refused.
- **`iss`:** exactly one issuer per environment, from config. Prod uses
  `https://auth.<domain>`. Staging and local dev use the Kinde development
  environment's host, which is `auth.staging.<domain>` or the `*.kinde.com`
  subdomain. Kinde's two environments sign with different keys, so a staging
  token fails in prod on the signature as well as on `iss`.
- **`aud`:** one Kinde API resource per Kinde environment, required to match
  exactly. Prod uses `https://api.<domain>`. Staging uses
  `https://api.staging.<domain>`. Local dev shares the development environment,
  so it uses the staging audience. It already shares the user pool (ADR 0014).
- **`exp` and `nbf`** are checked with **60 s** of clock tolerance.
- **`sub`** must be present. It is the mirror's `subject` (ADR 0014). No other
  claim is read.
- **JWKS:** fetched lazily, cached in memory per instance, and respecting the
  response's `Cache-Control`. A token whose `kid` isn't cached triggers one
  refetch, rate-limited to **one every 30 s per instance**. A key rotation then
  doesn't break sign-in, and a forged `kid` can't flood Kinde with fetches. The
  same verifier and cache serve the `user.deleted` webhook (ADR 0014).

### 4. Refresh, `401` and the cold start

- **Refresh before sending.** Before each API call, the client gets its token
  from the SDK and refreshes first if less than **2 minutes** remain. A cold
  start of a few seconds can't push a token past `exp` in flight, and the 60 s
  tolerance covers the rest.
- **On a `401`: refresh once, retry once.** The retry is safe because writes
  carry ADR 0006's batch key. If the retry also gets a `401`, the client treats
  the user as **signed out**. It drops to local mode with a sign-in prompt,
  **keeps local data**, and doesn't loop.
- **One `unauthenticated` kind, no sub-reasons.** An expired token, a bad
  signature, a wrong `iss` or `aud`, and a subject in the deletion outbox all
  answer the same `401` envelope. The client's response is the same for all of
  them, and telling them apart would reveal which accounts are being deleted.
- **A failed refresh isn't a sign-out.** If `auth.<domain>` can't be reached,
  the client keeps its signed-in state and retries later. Only an actual `401`
  after the retry, or a refresh refused with `invalid_grant`, signs the user out.
- **`/v1/wake` is independent of the session.** It fires when the app loads (ADR
  0011), in parallel with the SDK's silent refresh. It never waits for a token,
  never carries one, and is sent without credentials.

### 5. CORS: the API's job, step 1 of the request path

The Worker passes responses through unchanged (ADR 0013), so the API owns CORS.

- **Exact-match allowlist from config.** No wildcard, and no echoing the
  request's `Origin` back without checking it.

  | API | Allowed origin |
  |---|---|
  | `api.<domain>` | `https://<domain>` |
  | `api.staging.<domain>` | `https://staging.<domain>` |
  | local API | `http://localhost:<vite port>` |

  A request from an origin not on the list gets **no CORS headers** and is
  otherwise handled normally. The browser blocks the response, and the bearer
  check is the real boundary anyway.
- **No `Access-Control-Allow-Credentials`** on any route, `/v1/wake` included.
- **`Access-Control-Allow-Methods`:** `GET, HEAD, POST, PUT, DELETE`.
- **`Access-Control-Allow-Headers`:** `Authorization, Content-Type, FMSP-Wire,
  If-Match, If-None-Match`. The batch key travels in the body (ADR 0006), so it
  needs no header.
- **`Access-Control-Expose-Headers: ETag`.** `ETag` isn't CORS-safelisted, so
  without this the SPA can't read the save's `revision` from `loadSave` (ADR
  0009 section 1). *Amended 2026-12-23 (client v1 ticket 31):* `Retry-After` is
  exposed too. It isn't safelisted either, and the client honours it on a `429`
  (ADR 0023 §7).
- **`Access-Control-Max-Age: 7200`**, Chrome's cap, so the preflight that
  `FMSP-Wire` and `Authorization` force (ADR 0009) is paid about once every two
  hours.
- **`Vary: Origin`** on every response. Harmless now, and correct if a cache
  ever sits in front of the API.

### 6. Local dev runs its own API

The SPA on `http://localhost:<vite port>` talks to **an API running locally**,
configured for the Kinde development environment, against a **Neon dev branch**.
That costs nothing under ADR 0003's project allowance. **The staging API never
allows `localhost`.** If it did, any page on a developer's machine could call
staging with a token it had stolen.

*Amended 2026-12-27 (sc-204):* the database is the **local Postgres** that
`mise run db` starts, not a Neon dev branch.

## Amendments

- **ADR 0009, section 7, step 1** ("CORS, per the session model's policy") is
  defined by section 5 here. Its *Consequences* line for ticket 06 is met:
  `Max-Age` is 7200, the allowed headers include `FMSP-Wire` and `If-Match`, and
  `ETag` is added as an exposed header, which that ADR didn't list.

## Consequences

- **The client** stores no token and owns the before-send refresh, the
  refresh-once-retry-once rule, and sign-out to local mode with local data
  kept. It also owns the build-time gate on the localStorage flag. These go to
  the client map as a pointer.
- **Ticket 08 (RLS and the service-role boundary)** is unblocked. Its input is
  a verified `sub`, resolved to `users.id` through ADR 0014's just-in-time
  mirror insert.
- **Server config per environment:** the allowed origin, the Kinde issuer, the
  JWKS URL and the expected `aud`. None of these is a secret.
- **Kinde setup, when a business is provisioned:** an API resource per
  environment with the `aud` above, and the access-token lifetime set to 900 s
  and the refresh-token lifetime to 2,592,000 s in both environments.
- **Nothing was provisioned.**
