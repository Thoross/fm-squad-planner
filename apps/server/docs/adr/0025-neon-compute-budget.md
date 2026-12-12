# ADR 0025 — Neon's compute budget: accept suspension, pin the compute, ration timers

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/38-neon-trickle-floor.md`
Builds on: ADR 0003 (Neon Free), ADR 0009 (the status table and `unavailable`),
ADR 0011 (cold starts accepted, `/v1/wake`, a database-free health check), ADR
0016 (the sweep job, the RLS suite in CI), ADR 0023 (*Consequences*: the
trickle floor), ADR 0024 (the `sweep-*` secret bundles, the sweep schedule).
**Amends ADRs 0003, 0016 and 0024**: see *Amendments*.

## Context

ADR 0023 left a gap that no rate limit closes. Neon Free gives each project
**100 CU-hours a month**. Scale-to-zero fires after **5 idle minutes** and
cannot be disabled. A compute that never idles uses about 180 CU-hours at 0.25
CU. So one Neon-touching request every four minutes, far below every limit in
ADR 0023, keeps the compute awake and exhausts the month.

Facts checked on 2026-11-13 (Neon docs, *Plans*; the author's new Free project,
`subscription_type: free_v3`, read through the Neon API):

- **The budget is awake time.** 100 CU-hours is about **400 hours a month at
  0.25 CU**, roughly 13 hours a day. Trickle traffic has to keep the compute
  awake past that, not just reach it.
- **Free autoscales to 2 CU, and a new project defaults to 0.25–2 CU**
  (`default_endpoint_settings` on the new project). At 2 CU the same budget is
  about 50 hours. Burst load can burn the budget faster than any trickle.
- **Exhaustion suspends the compute "until the next billing period or until
  you upgrade."** Upgrading the organization to Launch mid-month restores
  access. Downgrading back to Free "resets the Free plan's monthly compute and
  network transfer allowances." The period is the calendar month in UTC
  (`quota_reset_at: 2026-12-01T00:00:00Z`).
- **Neon's consumption APIs are paid-only** (v2: Launch and up; legacy: Scale
  and up). Their data lags by about 15 minutes, and they do not wake a
  suspended compute.
- **But the project record itself carries usage on Free.** `GET
  /projects/{id}` returns `active_time_seconds`, `compute_time_seconds`,
  `cpu_used_sec`, `data_transfer_bytes` and `consumption_period_start`/`end`.
  The reference warns these are "not intended for billing or metering".
  They move on Free, with lag (section 5).
- **The project runs PostgreSQL 18** (18.7), not 17.

The realistic threat is not an attacker. It is the project's own code waking
Neon on a timer.

## Decision

### 1. Accept suspension as v1's failure mode

If the budget runs out, prod's compute is suspended until the 1st. **Recovery
is manual:** upgrade the organization to Launch for the rest of the month, then
downgrade to reset the allowances. At Launch's per-CU-hour price, the cost is a
few dollars, and no data is lost. No server-side gate on awake time is built.
The API cannot see Neon's state cheaply, and a gate would refuse legitimate
users to protect a quota that is cheap to restore.

**Revisit trigger:** the same as ADR 0011's, when anyone other than the author
relies on the app. A suspension is then an outage for other people, and the
answer is probably the Launch plan, not more engineering.

### 2. Pin every compute at 0.25 CU

Prod and staging computes are set to **min 0.25, max 0.25 CU** when they are
provisioned. This is not the default (section *Context*). It keeps the budget at
a predictable 400 awake hours. A heavy import is slower, not more expensive.
Revisit only together with section 1's trigger.

### 3. Only a person wakes Neon more often than daily

- **Nothing touches Neon on a timer more often than once a day.** That covers
  Cloud Scheduler, Cloud Run Jobs, cron, uptime checks and client code.
- **Each scheduled job is listed here with its cost.** Scheduled work's total is
  capped at **5 CU-hours per environment per month**. Today there is one job:
  the daily sweep (ADR 0016, ADR 0024 §5). One wake a day of about 5–6 minutes
  costs **~0.6 CU-hours a month**.
- **Any more frequent Neon touch is triggered by a person.** That means
  `/v1/wake` (ADR 0011 §2), and the client's `isCurrent` `HEAD`, which fires on
  focus and visibility (client ADR 0003 §10). No client code polls.
- **The health check stays database-free** (ADR 0011 §3). Every uptime probe
  hits only that path.
- **A new scheduled job amends this section,** adding its line and checking the
  total.

The same rule applies to staging, which is its own Neon project with its own
100 CU-hours (ADR 0003). CI never touches Neon (ADR 0016 §6).

### 4. On the wire, a suspended compute is just `unavailable`

When Neon refuses a connection for quota, the API answers ADR 0009's **`503`
with kind `unavailable`**. There is no new kind and no `WIRE_VERSION` bump. The
client already holds its copy and retries. Its retries reach Cloud Run, not
Neon, so they cost no CU-hours. Users see the client's ordinary unavailable
state. The fix is an operator's, so there is no "out of quota" message for
users.

The API logs one structured line, **`neon_quota_exhausted`**, when it
recognises Neon's quota error. The line carries `cause: compute | transfer`,
because the 5 GB transfer cap suspends the compute the same way (ADR 0023 §5).
It is logged **at most once per instance per 10 minutes**. The alerting ticket
pages on this exact line.

### 5. Early warning: the sweep reads the project's usage

- **The daily sweep job also calls `GET /projects/{id}`** on Neon's control
  plane. That call does not touch the compute, so it wakes nothing. The job logs
  **`neon_usage`** with the share of the period's CU-hours used:
  `compute_time_seconds / 3600 / 100`. That field counts CU-seconds, so it does
  not depend on section 2's pin. It also logs the share of the 5 GB transfer
  cap used, from `data_transfer_bytes`.
- **The alerting ticket pages at 80%.** At the trickle rate, that leaves about
  6 days to find the cause or upgrade.
- **The Neon API key goes inside the existing `sweep-*` secret's JSON**
  (ADR 0024 §1). It is not a new secret, so the Secret Manager budget doesn't
  change. Use the narrowest key Neon offers, one scoped to that environment's
  project.
- **Verified on Free, 2026-11-13.** After one probe, `active_time_seconds`
  went 0 → 60 and `compute_time_seconds` went 0 → 16 (≈ 60 × 0.25 CU) within
  20 minutes. **The figures lag and undercount.** The compute was awake for at
  least 5 minutes, and Neon says they are "not intended for billing or
  metering". They are good for a daily trend, not a meter. **At provisioning,**
  after the first day of use, compare `neon_usage` with the Console's usage
  figure. If the API figure runs well below it, lower the paging threshold to
  match.

## Alternatives rejected

- **A gate on Neon-touching routes** (a global budget on awake minutes or
  wake-ups). The API would have to infer Neon's state, and the refusal would
  need a new wire kind. It would refuse real users to save a few dollars.
- **A minimum Neon compute or a warming ping.** Ruled out by quota in ADR 0011,
  and it would be the trickle itself.
- **Polling usage more often than daily.** Neon's data lags about 15 minutes,
  and 80% at a daily cadence already leaves days of warning.
- **The paid consumption API.** It is unavailable on Free.

## Amendments

- **ADR 0003:** every compute is pinned at 0.25 CU (section 2). Neon Free
  projects default to 0.25–2 CU, so 100 CU-hours is 400 hours only when pinned.
- **ADR 0016 §6:** the RLS suite's CI container is **Postgres 18**, not 17.
  Neon's major version on a project created 2026-11-13 is 18.7. The suite's
  container tracks the major version of the provisioned projects.
- **ADR 0024 §1:** each `sweep-*` bundle gains that environment's Neon API key.
  **§5:** the sweep job also logs `neon_usage` (section 5).

## Consequences

- **Provisioning gains three steps per environment:** pin the compute at 0.25
  CU, create a project-scoped Neon API key, and add it to the `sweep-*` bundle.
- **One manual runbook entry:** on `neon_quota_exhausted` with
  `cause: compute`, upgrade to Launch, find the waking source, and downgrade
  once the month has reset.
- **The alerting ticket** (`39-alerting.md`) inherits two exact log lines,
  `neon_quota_exhausted` and `neon_usage` (80%), as signals to page on.
- **Any future timer** must clear section 3 before it ships.
