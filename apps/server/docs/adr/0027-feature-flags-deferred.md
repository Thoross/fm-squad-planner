# ADR 0027 — Feature flags deferred, with a named trigger and a default backing

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/40-feature-flags.md`
Builds on: ADR 0003 and ADR 0004 (no vendor quota coupled to the app, $0),
ADR 0009 (`WIRE_VERSION`, shipped API-first), ADR 0011 (the cold path), ADR
0016 (`SECURITY DEFINER` functions, identity-shaped tables), ADR 0018 (hard,
immediate deletion), ADR 0023 (§10: every figure in one `limits` module, and
the flag seam).
**Amends ADR 0023 §10**: see *Amendments*.

## Context

ADR 0023 §10 put every limit in one `limits` module read at startup, and named
feature flags as a later backing for it. Flags would add three things: changes
without a new revision, **per-account targeting**, and an audit trail. It left
open whether the project adopts flags at all.

Today the module already changes cheaply. The three limits most likely to move
(`NEW_ACCOUNTS_PER_DAY`, `NEW_ACCOUNTS_PER_IP_PER_DAY`, `READ_BYTES_PER_DAY`)
are environment variables, changed by one `gcloud run services update` in
seconds. Promoting any other constant costs one line. The only thing flags add
that this cannot is targeting one account, and with one operator and no users
yet, no account needs it.

## Decision

### 1. Not adopted for v1; deferred behind a named trigger

The project ships v1 with **no feature flags**. The `limits` module seam stays
exactly as ADR 0023 §10 defines it, so adopting flags later changes no call
site.

**Flags are adopted the first time either happens:**

- **one account needs a limit different from everyone else's** (a legitimate
  user hitting a budget, or an abusive one needing a tighter one); or
- **the same limit has to change more often than about once a month**, so
  revision churn becomes a nuisance.

Rejected:

- **Adopt now.** Nothing in v1 needs targeting. Either backing below costs
  design and test work for a case that cannot arise before launch.
- **Rule out.** The seam is already free. Ruling flags out would throw away
  an option that costs nothing to keep.

### 2. Scope, when adopted: limits only

- **Limits only.** Flags back the `limits` module and nothing else.
- **No release toggles for features.** One author deploys trunk to
  production, and staged wire changes already have a mechanism: a
  `WIRE_VERSION` bump shipped API-first (ADR 0009 §3).
- **No client flags.** The client's storage interface (client ADR 0007) and
  `WIRE_VERSION` are untouched. A per-account limit still reaches the client as
  the same `429` with kind `rate_limited` (ADR 0023 §7). Nothing on the wire
  depends on the figure.

### 3. Default backing, when adopted: a self-hosted `limit_overrides` table

Recorded now so the trigger does not reopen the vendor question. It may be
revisited when the trigger fires, but the burden is on the alternative.

```sql
create table limit_overrides (
  user_id     uuid        not null references users (id) on delete cascade,
  limit_name  text        not null,  -- a name from the limits module
  value       bigint      not null,
  reason      text        not null,
  set_by      text        not null,
  set_at      timestamptz not null default now(),
  expires_at  timestamptz,           -- null = until removed
  primary key (user_id, limit_name)
);
```

- **Read inside `hit_limits()`**, in `resolve_user`'s existing transaction
  (ADR 0023 §8). An unexpired override replaces the module's figure for that
  account and limit. There is no extra round trip to Neon, no startup fetch on
  ADR 0011's cold path, and no vendor quota.
- **Per account only.** IP and global limits stay in the module and in
  environment variables, because they have no owner to target.
- **Identity-table shape (ADR 0016 §5):** RLS forced, no policies, no grants.
  It is reached only through `hit_limits()`, a `SECURITY DEFINER` function.
- **A real foreign key with `on delete cascade`**, unlike `rate_counters`,
  whose text `scope_key` cannot cascade. ADR 0018's hard deletion therefore
  needs no new statement.
- **Writes are the author running SQL against the environment.** This is
  expected about once a year, so it gets no admin route and no UI. The audit
  trail is `reason`, `set_by` and `set_at`. `expires_at` lets a temporary bump
  lapse on its own.

Rejected: **a hosted flag vendor.** It is another free-tier quota coupled to
the app, the pattern ADRs 0003 and 0004 left Supabase over. Its SDK fetches
rules at startup, adding to the cold path. And its strengths (release toggles,
percentage rollouts, experiments) are outside section 2's scope.

## Amendments

- **ADR 0023 §10**: "Whether the project adopts flags at all is the map's
  feature-flags fog item" is answered by this ADR: deferred behind section 1's
  trigger. When adopted, the backing is section 3's table, not a vendor.

## Consequences

- **v1 builds nothing for this.** No table, no migration, no code. The only
  obligation is the one ADR 0023 §10 already sets: no figure is inlined outside
  the `limits` module.
- **When the trigger fires**, adopting is one migration, a lookup added to
  `hit_limits()`, and CI's RLS suite gains three checks: `limit_overrides` has
  the identity-table shape, it is absent from every grant, and deleting an
  account leaves none of its overrides.
- **No client, shared-package or wire change**, now or at adoption.
- **Nothing was applied.**
