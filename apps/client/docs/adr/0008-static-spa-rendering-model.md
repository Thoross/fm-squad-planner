# ADR 0008 — The client is a static SPA

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/13-spa-or-server-rendered.md`
Related: server ADR 0004 (API on Cloud Run, client hosting left open), server
ADR 0005 (domain layout)

## Context

The scaffold (ticket 01) built the client as a static SPA — `adapter-static`
with an `index.html` fallback and `ssr = false` — but recorded that as forced by
the scaffold rather than argued. The author reopened it over the account
management and admin sections. Server ADR 0004 left the client's hosting open
pending this decision, and two server tickets (the session model and the
identity provider) were waiting on whether the client would gain a server of its
own, since a same-origin cookie session proxied to the API would have removed
the cross-origin question altogether.

The author's concern, once pinned down, was **user experience** on gated routes
— a flash or spinner before the app knows whether anyone is signed in, and email
links landing on a half-loaded page — not security and not the size of the
account surface.

This ADR decides the rendering model only. **Which host serves the client is a
separate decision** (`Client Issues/client-half/issues/15-where-the-client-is-hosted.md`),
which this one narrows to static hosts.

## Decision

### 1. A static SPA, unchanged from the scaffold

`adapter-static`, `index.html` fallback, `ssr = false`. No client server, no
`adapter-node`, no container. The scaffold needs no change; the decision is now
argued rather than inherited.

### 2. Nothing in the v1 account lifecycle needs a client server

Verification, password reset, deletion and export all work against the API from
a SPA. **Email links point at `api.<domain>`**, which consumes the token and
redirects to an apex route that already knows the outcome. Tokens therefore
never sit in a client route or the browser history, and the shape matches what
provider documentation assumes. Deletion and export are ordinary authenticated
API calls.

### 3. The gated-route UX is an optimistic shell, not server rendering

Server rendering makes the cold-load experience **worse** on this stack, not
better: to redirect before paint, an SSR client would need its own Cloud Run
container awake, then a call to the API (a second cold start), which touches
Neon (a third). The user sees a blank tab for all of it. A static SPA paints its
shell from a CDN with no cold start and checks the session after paint.

The flash is handled in the client:

- A **signed-in hint** — a non-sensitive flag meaning "an account session
  probably exists", never a token or any session material — is kept in
  `localStorage`, because it must be readable synchronously at boot.
- With the hint set, the shell renders the account layout at once, with
  skeleton content, and redirects only if the session check comes back
  negative. Without it, the user is in local mode and the planner renders
  immediately.
- Sign-out clears the hint. A stale hint costs one brief bounce, never data.

The hint is not save data and lives outside the storage interface, so it does
**not** amend ADR 0003's "IndexedDB only" rule, which governs the local
implementation of saves.

The shell's states and the routing that uses them belong to
`Client Issues/client-half/issues/11-routing-and-app-shell.md`.

### 4. The topology is cross-origin but same-site

Under server ADR 0005 the client is on the apex and the API on `api.<domain>`.
Those are different origins but **the same site**, so `SameSite=Lax` cookies
flow on credentialed requests and Safari ITP does not treat them as
third-party. A same-origin proxy would have removed only **CORS**, at the cost
of a server in every API call. CORS is therefore required, with a static
allowlist of the production and staging apexes and credentials enabled. Per-PR
previews run local mode only, call no API, and need no entry.

**Cookie versus bearer is not decided here.** It belongs entirely to the
server's session-model ticket, which now decides it on a same-site footing.

### 5. The admin surface is not bound by this decision

The admin surface is roadmap, not v1. When it is built, its own effort chooses
between role-gated lazily loaded routes in this SPA (the default) and a
separate deployment. One rule is fixed now: **authorisation is the API's
alone.** A client route guard is UX, never a security boundary, anywhere in the
app.

### 6. "No network" means no server dependency

The design note's *"Local mode must work with no account and no network"* is
read as: **once loaded, nothing in local mode calls the API.** A static SPA
meets that by construction. Loading the app cold with the network off would need
a service worker; that stays open and is not committed to.

## Consequences

- The client's host is a static host. Ticket 15 chooses which; a container
  beside the API is off the table for the planner.
- The API owns CORS for two origins, and the email-link endpoints that consume a
  token and redirect.
- The app shell owns a "checking session" state and the signed-in hint.
- The admin surface, if it ever needs server rendering, can have it as its own
  deployment without revisiting this ADR.

## Rejected

- **Server-rendered client on Cloud Run (`adapter-node`).** Adds a cold start in
  front of first paint, does nothing for the local-first path that most new
  users take, and its main benefit, a same-origin session, is mostly already
  delivered by ADR 0005's same-site layout. Remaining gain: no CORS.
- **SSR for account and admin routes only, SPA for the planner.** Not needed
  for v1. Kept available for the admin surface through decision 5.
