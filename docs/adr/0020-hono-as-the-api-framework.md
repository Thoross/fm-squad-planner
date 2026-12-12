# ADR 0020 — Hono serves the API, with the request path as route groups

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/33-api-framework.md`
Builds on: ADR 0004 (a container on Cloud Run), ADR 0009 section 7 (the request
path), ADR 0011 section 5 (boot time does not choose the framework), ADR 0013
(the origin check), ADR 0014 (the `/v1/identity-events` webhook), ADR 0015
(the CORS policy), ADR 0016 (`withUser`), client ADR 0001 (the shared package,
Zod v4).

## Context

No earlier decision chose the framework. ADR 0009 is framework-free, ADR 0015's
verifier is a plain JWKS library, and ADR 0011 ruled boot time out as a
criterion. The candidates were Hono, Fastify, Express and a bare Node handler.
Each was judged on whether it can carry, without fighting it:

- ADR 0009 section 7's ordered pipeline: CORS, `FMSP-Wire`, auth, the body
  limit (`413`), Group A (`422`), Group C, then one transaction;
- ADR 0013's origin check ahead of all of it;
- ADR 0015's CORS policy, exactly;
- Zod v4 from the shared package;
- `HEAD` with `If-None-Match` answering `304`, and `If-Match` on `DELETE`.

Hono's source was read at 4.13.18 (the current release on 2026-11-13) for the
claims below about `cors()`, `bodyLimit()` and `HEAD`.

## Decision

### 1. Hono on `@hono/node-server`

The API is a Hono 4 app served by `@hono/node-server` inside ADR 0004's
container, on the Node version `mise.toml` pins.

- **Its middleware chain is the request path.** Each step in ADR 0009 is one
  middleware that answers or calls `next()`, so the order lives in one place
  per route group (section 3) and a test can check it.
- **It is built on web-standard `Request` and `Response`**, the same model as
  the Cloudflare Worker in front of it (ADR 0013).
- **`HEAD` comes free.** Hono sends a `HEAD` request to the `GET` handler and
  drops the body. The `GET` handler for a save therefore compares
  `If-None-Match` with the revision **before** it loads the save, so a `HEAD`
  or a matching `GET` costs one revision read and answers `304`.
- **`app.request()` runs a request without a socket**, so route and pipeline
  tests need no port and no running server.

Fastify was the runner-up: it has a mature lifecycle and the fastest router.
But its validation is built around JSON Schema and AJV, so Zod v4 needs a type
provider on top. Express 5 has weaker types and nothing on this list needs its
plugins. A bare `node:http` handler would mean writing our own routing, `HEAD`
handling and body reading for no gain.

### 2. CORS: an allowlist guard in front of Hono's `cors()`

Hono's `cors()` with an exact origin list does most of ADR 0015 section 5: it
echoes only a listed origin, exposes `ETag`, sets `Max-Age: 7200`, sends no
credentials, appends `Vary: Origin`, and answers a preflight with `204` before
any later middleware runs. So a preflight never reaches the `FMSP-Wire` check
or auth.

**The gap:** for an origin that isn't listed, it still sends
`Access-Control-Expose-Headers`, and on a preflight also `Allow-Methods`,
`Allow-Headers` and `Max-Age`. It only leaves out `Allow-Origin`. ADR 0015 says
such a request gets **no** CORS headers.

**Closed with a guard**: a small middleware ahead of `cors()` that calls
`next()` and skips `cors()` entirely when `Origin` isn't on the
per-environment allowlist. A listed origin goes through `cors()`, configured
with ADR 0015's values. ADR 0015 is unchanged.

*One consequence to keep:* the `Vary: Origin` that `cors()` appends is
therefore not sent to an unlisted origin. That matters only to a cache, and no
cache sits in front of the API. If one is ever added, the guard must set
`Vary: Origin` itself.

### 3. Route groups, one middleware stack each

Each kind of route is its own Hono sub-app with its own stack in ADR order. A
route skips steps **because of where it is mounted**, never because a
middleware checks the path.

| Group | Routes | Stack, in order |
|---|---|---|
| probe | the health path | none. Cloud Run's probes hit the container directly (ADR 0013), and the check stays database-free (ADR 0011) |
| wake | `/v1/wake` | origin check → CORS → handler (ADR 0009, ADR 0011) |
| identity events | `/v1/identity-events` | origin check → body limit → handler, which verifies Kinde's JWT and checks `timestamp`; a repeated event is harmless (ADR 0014). No CORS, no `FMSP-Wire`, no bearer |
| API | every other `/v1` route | origin check → CORS → `FMSP-Wire` → session (ADR 0015, then `resolve_user`, ADR 0016) → body limit → Group A → Group C → handler in one `withUser` transaction |

The **origin check** (ADR 0013) is one middleware shared by three groups: it
compares `X-Origin-Auth` in constant time against the current and previous
secret, answers a bare `404` on failure, and only then trusts
`CF-Connecting-IP`.

### 4. What is ours, not Hono's

- **Validation calls the shared package directly**, not `@hono/zod-validator`
  or `@hono/standard-validator`. Group A failures must come out as ADR 0009's
  error envelope with the shared package's rejection list, and a generic
  validator's error hook would just reshape what the package already returns.
- **`ETag` is the save's revision**, written by the handler. Hono's `etag()`
  middleware hashes the response body, which is the wrong identity and would
  need the body to be loaded first.
- **`bodyLimit()` is Hono's**, with an `onError` that returns ADR 0009's
  envelope with `413`. The limit's value is still open (the storage-cap fog).
- **`app.onError`** maps every thrown error to the envelope. An unexpected
  error is a `500` with no detail in the body.
- **The JWKS verifier** stays the plain library ADR 0015 chose. Hono's `jwk`
  middleware is not used, so that the bearer and the webhook share one
  verifier and one cache.

## Alternatives rejected

- **Fastify, Express, a bare handler**: section 1.
- **Writing our own CORS middleware.** About 30 lines, and independent of how
  Hono behaves. Rejected because the guard is shorter and keeps Hono's handling
  of preflights. Either is cheap to swap, because CORS is one middleware in
  three stacks.
- **Using `cors()` as it is and amending ADR 0015** to say "no
  `Allow-Origin`" rather than "no CORS headers". The browser blocks the response
  either way, but the ADR states the stricter rule and nothing pays for
  loosening it.
- **One global chain with path exemptions.** Shorter, but the probe, wake and
  webhook exemptions would end up in several middlewares, and a forgotten
  exemption fails open or closed silently.
- **Middleware listed inline on each route.** The most explicit option, but
  every route repeats the list and nothing keeps the copies in order.

## Consequences

- **Dependencies:** `hono` and `@hono/node-server`. No Hono validator, `jwk`
  or `etag` package.
- **A pipeline-order test per route group** asserts the stack in section 3.
  For example: a request with a bad `FMSP-Wire` and no token gets `outdated`,
  not `401`; an oversized body with no token gets `401`, not `413`; a request
  without `X-Origin-Auth` gets a bare `404` on every group but the probe.
- **A CORS test from an unlisted origin** asserts that no `Access-Control-*`
  header comes back, on a preflight as well as on a normal request.
- **Boot time** was not a criterion, and nothing here changes ADR 0011.
- **Nothing was built.** This effort produces decisions.

## Amended by

- **ADR 0022 (the storage cap and body limits)**: §4's `bodyLimit()` value is
  12 MiB on the API group and 64 KiB on identity events. Probe and wake read no
  body and take no limit.
- **ADR 0023 (rate limiting)**: §3's API stack runs the count limits after the
  session (sharing `resolve_user`'s transaction) and before the body limit, with
  byte budgets in the handler transaction. Wake runs a per-IP limit after CORS.
  Identity events count failed verifications per IP. The probe stays unlimited.
