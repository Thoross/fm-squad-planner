# ADR 0026 — Alerting: email only, one uptime check, one log policy

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/39-alerting.md`
Research: `docs/research/gcp-alerting-free-tier.md` (branch
`research/gcp-alerting-free-tier`, `c67a3c3`)
Builds on: ADR 0009 (real statuses), ADR 0011 (a database-free health check),
ADR 0013 (the Worker proxy), ADR 0016 (the sweep job), ADR 0023 (the limit
log lines), ADR 0024 (the spend cap and the $1 budget), ADR 0025
(`neon_quota_exhausted`, `neon_usage`, and no timers that touch Neon).
**Amends ADRs 0023 and 0025**: see *Amendments*.

## Context

ADR 0024 §7 covers cost: a $5 Cloud Run spend cap and a $1 alerts-only budget.
Nothing yet covers uptime, error rates, or the structured lines ADRs 0023 and
0025 log for an operator. Facts from the research, read on 2026-11-13:

- **Uptime checks are $0 for good.** There are 1M free executions a month,
  each checker location counts as one, and a check needs at least 3 (the `USA`
  region has exactly 3). Intervals are 1, 5, 10 or 15 minutes, and any public
  hostname can be a target. Alert policies on uptime metrics are permanently
  exempt from alerting charges.
- **Every other alert condition is $0 only until Google starts charging, no
  sooner than 2027-09-01.** It will then cost $0.35 per condition per month,
  with no free allowance, and email notice 90 and 30 days ahead.
- **Log-match policies have tight caps:** one condition each, 20 alerts and 20
  notifications a day, at least 5 minutes between notifications, and
  auto-close after 7 days by default.
- **Cloud Run's built-in `request_count` metric**, with its
  `response_code_class` label, is free. It does not include requests refused
  at the instance ceiling (`max-instances = 2`, ADR 0023).
- **No notification channel is billed.** Google recommends email as the
  dependable one.
- **Workers Free has no alert** for Worker errors or for hitting the
  100,000-request daily limit.
- Staging and prod share one GCP project (ADR 0024), so every per-project
  allowance is shared.

## Decision

### 1. Every alert goes by email, to one address

Every signal goes to one email notification channel, the author's. There's no
push, SMS, chat webhook or severity tier. The author is the only user, and ADR
0025 already accepts a Neon suspension until it is fixed by hand. So nothing
here needs to wake anyone.

**Revisit trigger:** ADR 0011's, when anyone other than the author relies on
the app. A push tier for "down" is the likely first change.

### 2. The signals, per environment

| Signal | Source | Fires when | Prod | Staging |
|---|---|---|---|---|
| **API down** | uptime check on `https://api.<domain>/<health path>` | ≥2 of 3 `USA` checkers fail for 5 min | ✓ | — |
| **5xx rising** | `run.googleapis.com/request_count`, `response_code_class = 5xx` | ≥5 in a rolling 10 min | ✓ | — |
| **Paged log lines** | one log-match policy on `jsonPayload.page` | any matching line | ✓ | ✓ (Neon lines only) |
| **Sweep failed** | Cloud Run Job completed-execution metric, `result = failed` | any failed execution | ✓ | ✓ |
| **Sweep missing** | the same metric, `result = succeeded` | no success in 26 h | ✓ | ✓ |

Staging has no uptime check and no 5xx alert: its traffic is the author's and
CI's, and CI catches those failures directly. It does keep the Neon lines and
the sweep alerts. Staging has its own 100 CU-hours (ADR 0025 §3), and a burned
budget would otherwise show up only as an unexplained failure in E2E or a
deploy.

### 3. The uptime check probes through the Worker, every 5 minutes

- **The target is `api.<domain>`'s health path**, not `run.app`. The check
  covers DNS, Cloudflare, the Worker, the `X-Origin-Auth` injection and Cloud
  Run. That catches the failures a "dumb pipe" hides, like a mismatched secret
  after rotation or the Worker's daily limit (error 1027), for which Workers
  Free has no alert of its own.
- **`USA` region, 5-minute interval:** about 26,000 executions a month (2.6% of
  the free allowance) and about 860 Worker requests a day (under 1% of the
  limit).
- **It only touches the database-free health path** (ADR 0011 §3, ADR 0025
  §3). It never wakes Neon.
- **To verify at provisioning:** Cloudflare's default bot and WAF protection on
  the Free zone must not challenge Google's checkers. If it does, add a
  skip rule for the health path alone.

### 4. 5xx counts responses; it is not a ratio

Traffic is sparse, so a percentage over a few requests swings wildly, and a
ratio with a minimum request count can't fire at all at this volume. Only 5xx
counts: a user's bad request is a 4xx. **Five or more in 10 minutes** stays
quiet for one cold-start timeout and its retry, and fires within minutes on a
broken deploy or a suspended Neon.

**Known overlaps and gaps:**

- A suspended Neon fires both this alert and `neon_quota_exhausted`. That's
  accepted, and the Neon alert's documentation says to expect both.
- Requests refused at the instance ceiling never appear in `request_count`. A
  sustained ceiling shows up as the uptime check failing. A brief one is not
  alerted on.

### 5. Log lines page through one `page` field and one policy

- **A line meant to alert carries `page: "<signal>"`.** One log-match policy
  fires on any line that has the field, and puts the signal's name and the
  environment's service into the email.
- **The code decides when to page**, not the alerting config. Thresholds stay
  with the code that knows them: ADR 0023's `limits` module and the sweep.
  Adding a signal adds a `page` value. It does not add a policy.
- **`page` marks a transition, not a repeat.** The policy is capped at 20
  alerts a day, shared across every signal, so a line that repeats must not
  carry `page` every time. Each signal pages **at most once per instance per
  UTC day**. The line itself keeps logging at its own cadence, without `page`.
  This keeps every signal well under the cap, so one signal cannot use up
  another's alerts.

The initial `page` values:

| `page` | Logged by | Pages when |
|---|---|---|
| `neon_quota_exhausted` | API (ADR 0025 §4) | the first occurrence that day; carries `cause` |
| `neon_usage_high` | sweep (ADR 0025 §5) | CU-hours or transfer share ≥ 80% |
| `global_limit_near` | API (ADR 0023 §2, §5) | a global count or byte budget passes 80% |
| `global_limit_refusing` | API (ADR 0023 §2, §5) | the first refusal that day under a global limit |

### 6. The sweep is watched for failures and for silence

The sweep is the only source of `neon_usage`, and it bounds deletion drift to
24 hours (ticket 26). If it stops running, both go quiet, and silence looks
like health. So there are two conditions on the built-in job metric: any
failed execution, and no successful execution in 26 hours. The second also
catches a broken or paused Scheduler (including one paused by the spend cap),
which leaves no execution to fail.

### 7. The configuration is Terraform

The channel, the uptime check and the four alert policies are defined in
Terraform, not set up in the console (ADR 0024 §8's rule). How Terraform is
laid out, where its state lives and who runs it is decided separately, in
`43-infrastructure-as-code.md`. The author has put GCP, Cloudflare and Neon all
in scope for it.

### 8. The 2027 alerting price is decided when Google gives notice

Uptime alerting stays free. The other three policies and four conditions (5xx,
log match, and the two sweep conditions) would cost about **$1.40 a month**
from 2027-09-01 at the earliest. **Build them now at $0.** When Google's 90-day
notice arrives, decide whether to accept the charge, which means raising ADR
0024's $1 alert budget, or cut back to the uptime check and the log policy.

## Alternatives rejected

- **Push or two tiers.** They are worth having only once someone else relies
  on the app (§1).
- **Probing `run.app` directly.** It misses the Worker, DNS and secret
  failures, which are the ones that break silently.
- **A 1-minute global check.** It costs 10× the executions and 8.6% of the
  Worker's daily budget, for detection speed nothing here needs.
- **A 5xx ratio.** It can't fire at this traffic (§4).
- **One log policy per signal.** The thresholds would live in two places, and
  each new signal would need a new $0.35 condition from 2027.
- **Alerting on every ERROR line.** It couples paging to every log call.
- **An external monitor** (UptimeRobot Free). It's viable, but it's a second
  vendor for something Cloud Monitoring does at $0 for good. It stays the
  fallback if §8 ever cuts the GCP policies.
- **Healthchecks.io as the sweep's dead man's switch.** The built-in job
  metric does the same with no extra vendor.

## Amendments

- **ADR 0023 §2 and §5:** the 80% warning and the hourly refusal error are
  still logged as written. The first warning and the first refusal error of
  each UTC day also carry `page` (§5 here).
- **ADR 0025 §4:** `neon_quota_exhausted` is still logged at most once per
  instance per 10 minutes, and carries `page` only on its first occurrence of
  the UTC day. **§5:** the sweep still logs `neon_usage` every day, and adds
  `page: "neon_usage_high"` when either share is ≥ 0.8.

## Consequences

- **Build surface:** one email channel, one uptime check, four alert policies
  (uptime, 5xx, log match, sweep with two conditions), the `page` field in the
  logger, and a once-per-day guard per signal per instance. Nothing is
  provisioned.
- **The runbook gains one entry per `page` value**, saying what to do. For
  `neon_quota_exhausted` that is ADR 0025's Launch upgrade.
- **Two provisioning checks:** Cloudflare doesn't challenge Google's checkers
  (§3), and a deliberately failed sweep execution sends an email.
- **One revisit is scheduled by an outside event**, Google's alerting-price
  notice (§8). The other is ADR 0011's trigger (§1).
