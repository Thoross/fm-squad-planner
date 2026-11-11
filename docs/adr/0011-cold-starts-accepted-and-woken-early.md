# ADR 0011 — Cold starts are accepted at $0, and the client wakes the API early

Status: Accepted
Date: 2026-11-10
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/19-cold-starts-in-the-signin-path.md`
Builds on: ADR 0003 (Neon), ADR 0004 (Cloud Run), ADR 0009 (the endpoint
surface).
**Amends ADR 0004 and ADR 0009**: see *Amendments*.

## Context

ADR 0004 claims the topology sits at $0 and also leaves "cold starts in the
sign-in path" unresolved. Those cannot both hold: the obvious mitigation, a
Cloud Run minimum instance, is billed at the idle rate for the whole month.

Two latencies stack on the first request after idle: Cloud Run's container
start, and Neon's scale-to-zero resume (5 minutes idle on Free, **not
disableable on Free**, a few hundred milliseconds, longer after days idle, with
cold buffers slowing the first queries). Neither is measured.

Three facts settle it without measuring:

- **A minimum instance removes only half.** Roughly $7–10/month for one idle
  instance at 1 vCPU / 512 MiB (an estimate, not a quote), and Neon still
  resumes, because the plan cannot keep it warm.
- **A timed warming ping is ruled out by quota.** Keeping Neon at its smallest
  size (0.25 CU) awake all month uses about 182 CU-hours against Free's 100.
- **The design note already accepted this once**, for Supabase's pause: a slow
  cold sign-in is "acceptable while the author is the main user, worth
  revisiting before anyone else relies on it". The vendor changed but the
  situation did not. The app is also local-first: the API is reached on sign-in
  and sync, not on every edit.

Whether sign-in itself reaches the API depends on the identity provider
decision (ticket 27): with a hosted vendor the cold start moves to the first
data fetch after sign-in; with self-hosted Better Auth it is the sign-in. Either
way it is the user's first interaction, so this decision holds for both.

## Decision

### 1. Run cold. No minimum instance. $0 stands, with the cold start accepted

`min-instances` is 0. The first request after idle is slow, and that is
accepted, not a defect.

**Revisit trigger:** when anyone other than the author relies on the app. The
measurement that would then inform it is recorded on ticket 19: time an idle
connect and a representative sign-in query from Cloud Run in `us-west1` against
Neon in `aws-us-west-2`, after 5 minutes idle and after 7 days.

### 2. `GET /v1/wake`: the client wakes both halves while the user is still typing

When the sign-in form opens, or a signed-in app loads, the client fires one
fire-and-forget `GET /v1/wake`. The handler opens a pooled connection and runs
`select 1`, then answers `204` with no body. That starts Cloud Run's boot and
Neon's resume together, overlapped with the user entering credentials or the
app rendering local data.

- **Unauthenticated and data-free**: it reveals nothing and is safe to repeat.
- **Skips the `FMSP-Wire` check and the session check** (ADR 0009 section 7,
  steps 2–3). An outdated or signed-out client still benefits from a warm API.
  CORS still applies.
- **Behind whatever rate limit the API applies**, like every route.
- **Triggered by a person, never by a timer**, so it wakes Neon only when
  someone is there and the 100 CU-hour quota is not at risk.
- **A failed wake is ignored.** It is a hint; the real request carries its own
  handling.

### 3. The health check stays database-free

Cloud Run's startup and liveness probes do not touch Postgres. A probe that
did would turn a Neon resume into a failed container start. Waking the database
is `/v1/wake`'s job alone.

### 4. The API promises nothing on a cold request; it is just slow

There is no special cold-path behaviour on the server. The client sets its
timeouts to allow for a cold stack. When a cold request still times out, ADR
0009 already treats it as transient, and ADR 0006's batch key makes the retry
safe. The "waking up" state in the UI is a client-repo detail.

### 5. Boot time does not choose the framework

Hono, Fastify, Express and bare Node differ by tens of milliseconds at boot;
Neon's resume is hundreds, and the wake request overlaps both. The framework
stays open, to be chosen on other grounds.

### 6. Builder defaults, not decisions

- Startup CPU boost on.
- A small image: multi-stage build, slim Node base, no dev dependencies.
- **Not** adopted: lazy-loading the shared package, or moving the first
  database touch off the request path. They add complexity the wake request
  makes unnecessary.

## Amendments

- **ADR 0004.** The consequence "cold starts now sit in the request path twice"
  is resolved here: accepted at $0, mitigated by `/v1/wake`, revisited when
  anyone else relies on the app.
- **ADR 0009, section 1.** The table gains a row with no interface operation:
  `GET /v1/wake` → `204`. **Section 7**: `/v1/wake` runs CORS, then its
  handler, and skips the wire and session steps.

## Consequences

- **The client** fires `/v1/wake` on sign-in form open and on signed-in app
  load, ignores its result, and sizes its request timeouts for a cold stack.
  That lands in the client repo.
- **The session model (ticket 06)** must let `/v1/wake` through CORS without
  credentials.
- **ADR 0004's $0 is confirmed, not qualified.** The cost is a slow first
  request after idle, accepted explicitly.
- **Nothing was applied.** This effort produces decisions.
