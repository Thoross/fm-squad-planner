# ADR 0023 — Rate limits counted in Postgres per account, in memory per IP, with byte budgets and two instances

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/36-rate-limiting.md`
Builds on: ADR 0003 (Neon Free: 1 GB, 100 CU-hours and 5 GB of transfer per
month), ADR 0004 (Cloud Run, scale to zero), ADR 0006 (`applied_batches` and its
24-hour purge), ADR 0009 (the status table, the error envelope and
`WIRE_VERSION`), ADR 0011 (`/v1/wake`, a database-free health check), ADR 0013
(limits live in the API and trust `CF-Connecting-IP` only after the origin
check), ADR 0014 (Kinde owns sign-up, sign-in and reset abuse), ADR 0016
(`resolve_user` and `SECURITY DEFINER` functions), ADR 0018 (hard, immediate
deletion), ADR 0019 (password change spends Kinde Management API calls), ADR
0020 (route groups), ADR 0022 (the storage cap and `lock_account()`).
**Amends ADR 0004, ADR 0009, ADR 0016, ADR 0020 and ADR 0022**: see
*Amendments*.

## Context

Earlier ADRs fixed where limits live (in the API, not the Worker; ADR 0013) and
what Kinde already covers (account-creation flooding, sign-in, reset and OTP
abuse; ADR 0014). What was left open: which routes get limits, the key on each,
where counters live, and what a refusal looks like.

**The threat is spend and capacity, not availability.** The finite things are:

- Neon's **1 GB**: about 100 accounts at ADR 0022's 10 MiB cap fill it.
- **`applied_batches`**, which grows outside the cap until its 24-hour purge.
  One 12 MiB batch rewriting ~25k rows stores a response of roughly 1.5 MB, so
  a count limit alone cannot bound it.
- Neon's **5 GB a month of transfer**. Exhausting it suspends compute until the
  cycle resets. A full read of a capped save is ~10 MiB, so about 500 full reads
  exhaust the month.
- Neon's **100 CU-hours a month**, and Kinde's **2,000 M2M tokens** on Free.
- The Worker's **100,000 requests a day**, which fails safe and bills nothing.

**Cloud Run shapes where counters can live.** It scales to zero and to several
instances. Per-instance memory is reset by every scale-down, and with N
instances a per-instance limit is really N times as large. `max-instances` was
unset, so N could be 100 (Cloud Run's default). Every API-group request already
opens Neon twice, for `resolve_user` and then `withUser`. A counter write there
costs one statement in a transaction that already exists. Wake and identity
events have no such transaction, so a Postgres counter there would wake Neon
purely in order to count.

## Decision

### 1. Two counter stores, split by route group, and two instances

| Route group (ADR 0020) | Counter store | Key |
|---|---|---|
| API | Postgres, `rate_counters` | `users.id`; new accounts also by IP and globally |
| wake | per-instance memory | IP (`CF-Connecting-IP`) |
| identity events | per-instance memory | IP |
| probe | none | — |

- **`max-instances = 2` per environment.** Real load is hobby scale and one
  instance serves it. The second covers a deploy overlap and a burst of
  cold-start wakes. With two, the in-memory multiplier is ×2 and easy to
  reason about. Past the ceiling Cloud Run itself answers `429` with no
  envelope, which the client already treats as `unavailable`.
- Rejected: **one mechanism everywhere** (all in-memory under a low
  `max-instances`). It cannot enforce anything longer than a burst, such as a
  daily budget, and an instance ceiling cannot see accounts, which is where
  storage, batch and token harms add up.
- Rejected: **nothing beyond `max-instances` and concurrency.** It caps compute
  but not storage fill, batch churn, transfer or M2M tokens.

### 2. New accounts: 3 a day per IP, 50 a day globally

`resolve_user`'s just-in-time insert cannot be limited per account, because it
creates the account. One verified Kinde identity makes exactly one row, so
minting rows means minting verified identities, which costs an attacker one
mailbox each. That is the capacity attack ADR 0022 passed on.

- On `resolve_user`'s **insert branch only**, two counters are checked:
  - **per IP: 3 a day**, which stops the simple script;
  - **globally: 50 a day per environment**, which turns "fill prod in an
    afternoon" into weeks, visibly.
- Over either limit the identity gets `429` and **no row is created**. The
  person keeps working in local mode, so this fails safe, like the Worker's
  error 1027. A returning user never pays for these checks.
- **Both are environment variables**, `NEW_ACCOUNTS_PER_IP_PER_DAY` and
  `NEW_ACCOUNTS_PER_DAY`, so a real spike can be met with one
  `gcloud run services update --update-env-vars`: a new revision in seconds,
  with no build, commit or migration. They are not secrets, so Secret Manager's
  version budget is untouched. Raising one accepts more storage risk on purpose.
- **Signal:** one structured log warning when a day's count passes 80% of a
  global limit, and one error per hour while refusing. Turning these into a
  pushed alert is the map's alerting fog item.

Rejected: a settings table for these values. It changes without a revision,
but needs a write path the map does not have.

### 3. Per-account limits on the API group

Keyed on `users.id`, counted after `resolve_user`. The token's `sub` maps 1:1
to it, so keying on `sub` would add nothing. Keying on IP was rejected: shared
NATs and carriers would pool legitimate users, and an attacker with accounts
rotates IPs anyway.

| Route | Limit per account | Protects |
|---|---|---|
| every API-group route | **120 a minute** | CU-hours against tight loops |
| `applyBatch` | **60 a minute** + section 4's budget | CU-hours; `applied_batches` |
| `loadSave`, `getSnapshot` | section 5's read budgets | Neon transfer |
| `createSave` | **10 a day** | 3 saves at most, so 10 covers delete-and-recreate and import retries; each call can carry 12 MiB to parse |
| `checkCapacity` | **30 an hour** | it measures the account |
| `POST /v1/account/password-change` | **3 an hour and 5 a day** | Kinde Management API calls and M2M tokens (ADR 0019) |
| `deleteSave`, `setActiveSave`, account deletion | the general limit only | bounded by what exists to delete |

`HEAD` (`isCurrent`, answering `304`) moves no save bytes and takes only the
general limit.

### 4. `applied_batches`: 2 MiB per account

- Right after ADR 0006's lazy 24-hour purge, the batch transaction sums
  `pg_column_size(response)` over the account's remaining rows. **Over 2 MiB,
  the batch is refused with `429`** before it is applied.
- **Every batch takes `lock_account()` first, pure-delete batches included**,
  so two batches cannot both pass the check. This widens ADR 0022 §5, which
  exempted pure-delete batches.
- Legitimate use is far below this. A full re-import of a large save stores a
  response in the tens of KiB. Worst case per account becomes 10 MiB + 2 MiB,
  so the "about 100 capped accounts fill prod" figure becomes about 80. Section
  2's global limit already makes that slow and visible.

Rejected: shrinking the stored response, for example to a hash. A replay must
return the original answer exactly (ADR 0009), so the response has to be kept.

### 5. Read budgets: 50 MiB per account and 150 MiB globally, a day

- **The bytes counted** are the response bodies of `loadSave` and
  `getSnapshot`, the two reads that carry a save-sized payload.
- **Per account: 50 MiB a day.** That is five full loads of a capped save, or
  hundreds of loads of a typical 100–300 KiB save.
- **Globally: 150 MiB a day per environment**, about 4.5 GB a month, under
  Neon's 5 GB. It is an environment variable, `READ_BYTES_PER_DAY`, raised and
  logged like section 2's limits. Without it, 50 accounts × 50 MiB would still
  exhaust the cap. A day of refused full reads is far better than compute
  suspended for the rest of the month: writes and `HEAD` keep working, and the
  client still holds its copy.
- **The bytes are added after the read and checked by the next one.** The
  request that crosses the line succeeds, and the next is refused. The
  overshoot is at most one save, and nothing has to predict sizes.

Rejected: only a per-account budget. It has the same gap ADR 0022 named: it
bounds each account, not how many accounts exist.

### 6. Unauthenticated groups: per instance, per IP

- **Wake: 6 a minute per IP per instance** (12 across two instances). The
  client calls it on load and perhaps on refocus.
- **Identity events: only failed verifications count**, 20 a minute per IP per
  instance. Over the limit the route answers `429` before reading the body.
  Verified events are never limited: they come from Kinde's IPs, Kinde retries,
  and a repeated event is harmless, so throttling would only delay
  deletions. Forged traffic is already bounded by the 64 KiB body limit and a
  cheap JWT check against a cached JWKS.
- **The probe is never limited.** It is public (ADR 0013 exempts it from the
  origin check), but it does no I/O, and `max-instances = 2` bounds what a
  flood costs.
- In-memory counters are a fixed-window map, pruned on every access, so memory
  is bounded by distinct IPs per window.

### 7. The refusal: `429` with a new kind, `rate_limited`

```json
{ "error": { "kind": "rate_limited", "reason": "read_bytes", "scope": "account", "message": "…" } }
```

with `Retry-After: <seconds until the window rolls>`.

- **`reason`** is one of `requests`, `batches`, `batch_store`, `read_bytes`,
  `create_save`, `capacity_check`, `password_change`, `new_account`, `wake`,
  `identity_events`. **`scope`** is `account`, `ip` or `global`. This follows
  ADR 0022's `full` + `reason` pattern.
- **A new kind, not `unavailable`,** because the remedies differ. `unavailable`
  means retry soon. A daily budget means not until tomorrow, and the
  new-account limit means stay in local mode today. Mapped to `unavailable`,
  the client would retry into a wall.
- It joins the mode-neutral `StorageError` kinds (client ADR 0007). **Local
  mode never raises it.** It changes the wire, so it is a `WIRE_VERSION` bump,
  shipped API-first (ADR 0009 §3). *Amended 2026-12-23 (client v1 ticket 31):*
  shared `0.9.0` adds the kind with no bump. The API has sent it since before
  any client called it, so no released client misreads it.
- Cloud Run's own `429` (over `max-instances`) has no envelope and stays
  `unavailable` under ADR 0009's "anything unmapped" rule.

### 8. Placement in ADR 0020's stacks

**API group:** origin check → CORS → `FMSP-Wire` → session (JWT) →
**`resolve_user` + count limits** → body limit → Group A → Group C → handler
transaction **(+ section 4's and section 5's budgets)**.

- **Count limits come after auth**, because they need `users.id`, and
  **before `bodyLimit()`**, so an over-limit 12 MiB request is refused before
  its body is read, which protects the heap the deploy ticket is sizing. CORS
  comes first, so the browser can read the `429`.
- **They share `resolve_user`'s short transaction.** No new round trip to Neon.
- **Byte budgets live where the bytes are known**: the batch budget in the
  batch transaction after the purge, the read budget in the read's transaction.
- **Attempts count, not successes.** A refused or invalid request still costs
  CU.

**Wake:** origin check → CORS → limit → handler. **Identity events:** origin
check → body limit → handler, which counts failed verifications; the limit is
checked ahead of the body.

### 9. The Postgres counter

```sql
create table rate_counters (
  scope_key    text        not null,  -- users.id, an IP, or 'global'
  limit_name   text        not null,
  window_start timestamptz not null,  -- aligned to the minute, hour or UTC day
  count        bigint      not null,
  primary key (scope_key, limit_name, window_start)
);
```

- **Fixed windows** aligned to the minute, hour or UTC day. Byte budgets use
  the same table, with bytes as the count.
- **Reached only through `SECURITY DEFINER` functions** under ADR 0016 §2's
  rules: `hit_limits(...)`, which increments and checks several counters in one
  call, and `add_read_bytes(...)`. Both are granted to `app`. RLS is forced with
  **no policies and no grants**, like the identity tables, because IP and
  global rows have no owner.
- **Old windows are purged lazily** in the same calls, like `applied_batches`.
  No scheduled job.
- **Account deletion deletes the account's rows explicitly**, in
  `delete_own_account()` and `delete_user_by_subject()`, matching ADR 0018's
  hard, immediate deletion. `scope_key` is text, so no foreign key cascades.
- **IP addresses are stored for at most a day**, only in the new-account
  counters, and are purged with their window.

### 10. Every figure lives in one `limits` module

All limits, the constants and the environment variables alike, are defined in
one module that is read once at startup. Call sites read from it. Nothing
inlines a figure.

**Promoting a constant to an environment variable later** costs one line in the
startup config schema, defaulting to today's constant. No call site changes. No
wire change, since `429` and its envelope do not depend on the figure. No
migration, since counter rows are keyed by limit name and window, not by value.
One more non-secret variable goes in the deploy config. Minutes of work and one
deploy.

**Backing the module with feature flags later** uses the same seam: the module
reads a flag client, with today's constants as fallbacks. It would add changes
without a new revision, **per-account targeting** (which environment variables
cannot do) and an audit trail. The costs:

- a hosted flag vendor is another free-tier quota coupled to the app, the
  pattern ADRs 0003 and 0004 left Supabase over;
- a self-hosted `limit_overrides` table read in the existing transaction
  avoids that and still targets accounts at $0;
- a remote SDK fetches its rules at startup, which adds to ADR 0011's cold
  path, so it must start from defaults and never block on the fetch.

It is worth it the first time a limit must change for one account, or more
often than a redeploy is tolerable. Whether the project adopts flags at all is
the map's feature-flags fog item.

## Amendments

- **ADR 0004**: the service runs with `max-instances = 2` per environment
  (section 1). `min-instances` stays 0 (ADR 0011).
- **ADR 0009**:
  - §2: add `429` → error envelope, kind `rate_limited`, with `reason`,
    `scope` and `Retry-After` (section 7);
  - §3: shipping the new kind is a `WIRE_VERSION` bump (not in the end: §7);
  - §7: the request path gains the count limits after the session and before
    the body limit, and the byte budgets in the transaction (section 8).
- **ADR 0016**, §2: the function table gains `hit_limits()` and
  `add_read_bytes()`, granted to `app`. §5: `rate_counters` takes the
  identity-table shape: RLS forced, no policies, no grants. `delete_own_account()`
  and `delete_user_by_subject()` also delete the account's counter rows.
  `resolve_user()` checks the new-account limits on its insert branch.
- **ADR 0020**, §3: the stacks gain the limits as placed in section 8.
- **ADR 0022**, §5: every batch takes `lock_account()`, pure-delete batches
  included (section 4).

## Consequences

- **The client** handles `rate_limited`: it words the refusal by `reason`,
  honours `Retry-After` instead of its bounded transient retry, and on
  `new_account` stays in local mode. The shared package's error-envelope type
  gains the kind and the optional `scope`. This ships in a package release
  (shared `0.9.0`, with no `WIRE_VERSION` bump: §7).
- **The deploy path** inherits `max-instances = 2`, three non-secret
  environment variables (`NEW_ACCOUNTS_PER_DAY`,
  `NEW_ACCOUNTS_PER_IP_PER_DAY`, `READ_BYTES_PER_DAY`), and one fact: the
  Worker's 100,000 requests a day do **not** keep Cloud Run at $0 on their own.
  At ~200 ms of CPU each that is ~600k vCPU-seconds a month against a free
  tier of 180k. Under sustained abuse, `max-instances` and the per-account
  limits are what bound the bill.
- **Not covered, and handed to the map as fog:**
  - **Neon's CU-hour floor under trickle traffic.** One request every four
    minutes, far below any sensible limit, keeps Neon from idling. That is
    about 180 CU-hours a month against 100, and compute is suspended. No rate
    limit stops it.
  - **Alerting.** An uptime check may poll only the database-free health path.
    Polling Neon would be the trickle above. Database health must come from
    real-traffic errors.
  - **Feature flags**, per section 10.
- **CI's RLS suite** (ADR 0016) gains tests:
  - `rate_counters` has RLS forced, no policies and no grants, and passes the
    "every table" lint as an identity-shaped table;
  - `hit_limits()` and `add_read_bytes()` set `search_path` and are executable
    only by `app`;
  - account deletion leaves no counter rows for that account;
  - a pure-delete batch takes `lock_account()`.
- **API tests** cover: the `429` envelope and `Retry-After`; an over-limit
  12 MiB request refused without reading its body; the new-account limit
  creating no row; the read budget refusing the request after the one that
  crossed it.
- **Nothing was applied.**

## Amended by

- **ADR 0024 (deploy path, secrets and spend cap)**: the limits live in
  `deploy/<env>.env.yaml`, applied on every deploy. The
  `gcloud run services update --update-env-vars` override is for emergencies,
  and must be followed by a commit to that file, or the next deploy reverts it.
