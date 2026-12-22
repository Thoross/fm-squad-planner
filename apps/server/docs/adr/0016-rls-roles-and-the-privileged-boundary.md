# ADR 0016 — RLS: one non-bypass runtime role, cross-user work only through named functions

Status: Accepted
Date: 2026-11-11
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/08-rls-policies.md`
Builds on: ADR 0001 and 0002 (the denormalised `user_id` and composite FKs),
ADR 0003 (Neon, pooled connection), ADR 0006 (conditional writes, the UUID
collision rule), ADR 0009 (request path, `404` for missing-or-not-yours),
ADR 0014 (Kinde, the `users` mirror and outbox), ADR 0015 (session model).
**Amends ADR 0014**: see *Amendments*.

## Context

The design note puts the guarantee that users never see each other's data in
two places: the API authorises every request against the session, and
row-level security keyed to the user backs it at the database. Neither is relied
on alone.

Since ADR 0003, the client reaches Postgres only through the API, so RLS is
defence in depth rather than the boundary a browser hits. Since ADR 0014,
identity lives in Kinde and Postgres holds a `users (id, subject)` mirror.
Postgres never sees a token. The API verifies it (ADR 0015) and must tell
Postgres who the user is.

Three runtime jobs cannot run inside one user's scope:

- the just-in-time mirror upsert, which produces the `users.id` that the scope
  needs;
- the `user.deleted` webhook, which deletes by subject;
- the daily sweep, which lists every local subject.

The design note says the service role is "never used to serve a user request".
The Supabase research (ticket 02) found that Supabase's own guidance is only
conditional: keep the key server-side and enforce authorisation yourself. **This
ADR's rule is the project's own call, stricter than both.** No documentation
compels it.

**A Neon fact that shapes everything below** (Neon docs, *Manage roles*, updated
2026-11-05): every role created through the Neon Console, the API, or
`neon roles create` without `--access` joins `neon_superuser`, which carries
`BYPASSRLS`, `pg_read_all_data` and `pg_write_all_data`. The project's default
`neondb_owner` is one of them. Only a role made with SQL `CREATE ROLE` starts
unprivileged. A role made the obvious way would silently void RLS.

## Decision

### 1. Roles: no credential the API holds bypasses RLS

| Role | Made by | Bypasses RLS | Used by |
|---|---|---|---|
| `neondb_owner` | Neon, with the project | yes (`neon_superuser`) | **migrations only**, from CI. Owns every table and function |
| `app` | SQL `CREATE ROLE … LOGIN`, in a migration | **no** | the API service, for every request and the webhook |
| `sweeper` | SQL `CREATE ROLE … LOGIN`, in a migration | **no** | the sweep job only |

- `app` and `sweeper` are **never** created or have their passwords reset
  through the Console, API or CLI in a way that grants `neon_superuser`. They
  own no objects. Credentials live in Secret Manager, one secret per role, and
  the API service's identity cannot read `sweeper`'s.
- **Every table** has `ENABLE ROW LEVEL SECURITY` **and**
  `FORCE ROW LEVEL SECURITY`.
- **Startup assertion.** The API and the sweep each check, before serving, that
  `current_user` has no `BYPASSRLS`, owns no relation, and is not a member of
  `neon_superuser`, `pg_read_all_data` or `pg_write_all_data`. If any fails they
  exit. This is the one check that runs against real Neon on every deploy and
  every branch, since roles are copied into child branches.

### 2. Cross-user work: named `SECURITY DEFINER` functions, nothing else

Each function is owned by `neondb_owner`, so it runs with that role's bypass,
which is the point: the capability is exactly the function's body and no more.
Rules for every one:

- `SET search_path = pg_catalog, public`, with schema-qualified references in
  the body;
- `REVOKE EXECUTE … FROM PUBLIC` (Postgres grants it to `PUBLIC` by default),
  then `GRANT EXECUTE` per role;
- no dynamic SQL.

| Function | Does | `app` | `sweeper` |
|---|---|---|---|
| `resolve_user(subject text) → uuid` | `insert … on conflict (subject) do nothing`, returns `id`; returns **null** for a subject in `pending_identity_deletions` (→ `401`, ADR 0014 step 3) | ✓ | |
| `delete_own_account()` | deletes the user named by `app_user_id()` and writes the outbox row; full semantics are ticket 11's | ✓ | |
| `record_identity_deleted(subject text)` | sets `identity_deleted_at` on that subject's outbox row if it has none; creates no row (ADR 0018 §3, server v1 ticket 14) | ✓ | |
| `delete_user_by_subject(subject text)` | idempotent local delete. It also writes the subject's outbox row, or confirms the one there, by setting `identity_deleted_at`, with or without a `users` row, so a token that outlives the identity gets `401` (ADR 0018 §4, server v1 ticket 16) | ✓ (webhook, after JWT verification) | ✓ |
| `list_subjects()` | every local subject, for the sweep (server v1 ticket 17) | | ✓ |
| `list_unconfirmed_identity_deletions()`, `confirm_identity_deletion(subject text)`, `purge_identity_deletions(older_than interval)` | the sweep's outbox helpers: list the rows to retry, confirm one, purge the old ones (ADR 0018 §4, server v1 ticket 17) | | ✓ |

**Enumeration stays out of the request-serving process.** A compromised `app`
can delete a user only by naming a Kinde subject it already knows. Subjects are
opaque and `app` cannot list them. Only `sweeper` can list.

### 3. The sweep is a separate Cloud Run Job

ADR 0014's daily sweep runs as a **Cloud Run Job**, triggered by Cloud
Scheduler, connecting as `sweeper`. It holds its own Kinde Management API
credential. The API holds one too, for the outbox call after a self-delete
and for starting a password change (ADR 0019 §2), so it carries the
`delete:users` and `update:users` scopes. The sweep's carries `delete:users`
and `read:users`: it finds the users Kinde no longer has by listing Kinde's
users, then looks up each missing one before deleting anything (server v1
ticket 17).

Rejected: the sweep as an API endpoint that Cloud Scheduler calls with OIDC.
That puts enumeration inside the process this ADR keeps it out of.

### 4. How `users.id` reaches Postgres

Neon's pooled endpoint is PgBouncer in transaction mode, so only
transaction-scoped state is safe.

- **One entry point.** The data layer exports `withUser(userId, tx => …)` and
  nothing that runs SQL outside it. It checks out a connection, runs `BEGIN`,
  then `select set_config('app.user_id', $1, true)` (a bind parameter, which
  `SET LOCAL` cannot take), runs the callback, commits, and releases in
  `finally`. **Every query runs inside it, reads included.** There is no
  autocommit path.
- The pool object may live at module scope because it holds no user state. **A
  checked-out client never outlives a `withUser` call.** This is ADR 0015's "no
  database client or connection state survives a request".
- **Session-level `SET` and `RESET` are forbidden** in application code.
- **Fail-closed predicate:**
  ```sql
  create function app_user_id() returns uuid
    language sql stable
    as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
  ```
  An unset value, which is `''` after a local setting resets, gives NULL. Every
  `USING` then matches nothing and every `WITH CHECK` fails. A forgotten
  `withUser` yields empty reads and refused writes, never another user's rows.
- **The pre-user step.** After ADR 0015's token check, the middleware calls
  `resolve_user` in **its own short transaction**, outside `withUser`. The
  request's work, ADR 0009 step 7's batch transaction included, then opens with
  `withUser`.

### 5. Policies and grants

**User-owned tables** are every table carrying `user_id`: the spine (ADR 0001),
the squad tables (ADR 0002), `active_saves` (ADR 0009), `applied_batches` and
`save_revisions` (ADR 0006), and snapshots. Each gets:

```sql
create policy owner on <table> for all to app
  using (user_id = app_user_id())
  with check (user_id = app_user_id());
grant select, insert, update, delete on <table> to app;
```

No `TRUNCATE` and no DDL. How the policy closes each attack:

- **Insert or update naming another user's `user_id`:** refused by `WITH CHECK`.
- **Insert with your own `user_id` under another user's parent:** refused by the
  composite FK `(parent_id, user_id)`. Postgres reports it identically to a
  missing parent, so ADR 0006 maps it to `gone` and nothing leaks.
- **Re-parenting to another user's parent:** refused by the same FK.
- **A create whose client-chosen id already exists under another user:** the
  primary-key index is the one structure that sees across users. ADR 0006
  already refuses the batch as `invalid` and returns nothing about the row. The
  residual signal, *applied* versus *invalid* for a guessed id, is **accepted**:
  ids are v4 UUIDs and cannot usefully be guessed.

**Catalogue tables (the six of ADR 0002):** `grant select` only, and a
`for select to app using (true)` policy. The policy adds nothing beyond the
grant. It exists so "every table has RLS forced and at least one policy, or is
an identity table" is one lint with no exceptions list. It deliberately does not
require `app_user_id()`, since catalogue data is not sensitive.

**Identity tables (`users`, `pending_identity_deletions`):** RLS forced, **no
policies and no grants** to `app` or `sweeper`. They are reachable only through
the functions in section 2.

### 6. Testing: the database layer, with the API bypassed

The suite runs in CI against a **Postgres 18 container**, Neon's major version,
with the real migrations applied, and a **PgBouncer transaction-mode container**
in front of it for the leak test. It connects directly as `app` and `sweeper`.

1. **Catalog lints** (`pg_class`, `pg_policy`, `pg_roles`, `pg_proc`,
   `pg_auth_members`):
   - every table has RLS enabled and forced;
   - every table with a `user_id` column has exactly the owner policy;
   - `app` and `sweeper` own nothing and lack `BYPASSRLS`;
   - no function is executable by `PUBLIC`;
   - every `SECURITY DEFINER` function sets `search_path`;
   - neither role has a grant on the identity tables.

   These catch the likeliest regression: a table added later without RLS.
2. **A cross-user matrix generated from the catalog**, not hand-listed. For each
   user table, seed users A and B, then act as A:
   - `SELECT` of B's rows sees nothing;
   - `UPDATE` and `DELETE` touch zero rows;
   - `INSERT` with B's `user_id` is refused;
   - `INSERT` under B's parent is refused as an FK violation;
   - with `app.user_id` unset, everything sees nothing.
3. **Mechanism tests:**
   - the local setting does not survive onto the next transaction through
     PgBouncer;
   - `resolve_user` returns null for an outbox subject;
   - `delete_own_account` cannot reach another user;
   - `sweeper`-only functions are not executable by `app`;
   - the startup assertion rejects a role with `BYPASSRLS`.

The CI container has no `neon_superuser`, so the startup assertion in section 1
is what covers Neon-specific role drift.

## Alternatives considered

- **A privileged runtime role** (the "service role" pattern): the API holds a
  second, bypassing credential for the three cross-user jobs. Rejected: SQL
  injection in any handler that can reach that credential becomes arbitrary
  cross-user SQL. Named functions bound the damage to their bodies.
- **Policies that join up the spine** instead of denormalised `user_id`. Already
  rejected by ADR 0001. The composite FK keeps the copy from drifting.
- **Resolving the user inside the request's transaction.** Saves a round trip
  but mixes the identity step into the work it scopes. Rejected for clarity.
- **A Neon branch per CI run.** More faithful, but slower, it churns the branch
  quota and needs a CI secret. The startup assertion covers the Neon-specific
  difference instead.

## Amendments

- **ADR 0014, step 5** ("the mechanism is ticket 08's"): defined by sections 2
  and 4 here. The just-in-time insert and the outbox `401` check of steps 2 and 3
  are both performed by `resolve_user`. The sweep in step 4 runs as the Cloud Run
  Job of section 3.
- ADR 0006's and ADR 0009's "takes the owner-only RLS shape (ticket 08)" are
  met by section 5.

## Consequences

- **Ticket 11 (account deletion)** gets `delete_own_account()` as its database
  entry point. It runs as `neondb_owner`, so the FK cascade from `users` is not
  filtered by RLS, and RI actions are not subject to it anyway. Its full
  sequence, the outbox and the Kinde call, stays 11's.
- **Migrations own role creation.** The first migration creates `app` and
  `sweeper` by SQL. Passwords are set by `ALTER ROLE … PASSWORD` from CI and
  written to Secret Manager, never through the Neon Console.
- **Infrastructure:** one more Cloud Run Job, one more Scheduler trigger, and one
  more secret.
- **Open item: whether a once-a-day Cloud Run Job stays at $0** on the free tier
  (ADR 0004's constraint). Fallback: the sweep as an endpoint on a **separate**
  Cloud Run service that holds the `sweeper` secret, not on the API.
- **Nothing was provisioned.**

## Amended by

- **ADR 0022 (the storage cap)**: §2's table gains `lock_account()`, granted
  to `app` only. It takes `for update` on the caller's `users` row and returns
  nothing, so `app` still holds no grant on the identity tables.
- **ADR 0023 (rate limiting)**: §2's table gains `hit_limits()` and
  `add_read_bytes()`, granted to `app`. `rate_counters` takes the identity-table
  shape in §5: RLS forced, no policies, no grants. `resolve_user()` checks the
  new-account limits on its insert branch. `delete_own_account()` and
  `delete_user_by_subject()` also delete the account's counter rows.
- **ADR 0024 (deploy path, secrets and spend cap)**: each role's credential is
  one field of its process's secret bundle (`api-<env>` or `sweep-<env>`), not a
  secret of its own. The API's identity still cannot read the sweeper's. The
  open item on the daily Cloud Run Job is closed: it is $0, within Jobs' own
  free allowance, so the fallback sweep service is not needed.
- **ADR 0025 (Neon compute budget) and client ADR 0020 (test strategy)**,
  recorded 2026-11-13: §6's container is **Postgres 18**, not 17. Neon
  provisioned 18.7 on 2026-11-13, and the client's conformance job runs the
  staging API image against Postgres 18, so both CI databases match production.
  The container tracks the major version of the provisioned projects.
