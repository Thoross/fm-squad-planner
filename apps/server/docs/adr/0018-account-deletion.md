# ADR 0018 — Account deletion: hard, immediate, local first, and the outbox outlives the token

Status: Accepted
Date: 2026-11-11
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/11-account-deletion-cascade.md`
Builds on: ADR 0001 and 0002 (the `on delete cascade` from the user row),
ADR 0009 (endpoint surface, export has no endpoint), ADR 0014 (Kinde, the
`users` mirror and the `pending_identity_deletions` outbox), ADR 0015 (15-minute
access token, 60 s skew), ADR 0016 (`delete_own_account()`, the sweep job),
ADR 0017 (no application-sent mail in v1).
**Amends ADR 0009, ADR 0014 and ADR 0016**: see *Amendments*.

## Context

The design note puts account deletion in v1 with one hard requirement: it
removes the user's data **in fact**, not merely hides it. It leaves soft or hard,
and what happens to snapshots, to the builder.

Most of the mechanism is already decided. ADR 0014 keeps the cascade a real
foreign key from a local `users (id, subject)` mirror, and makes deletion ours,
local first, through an outbox. ADR 0016 gives it a database entry point,
`delete_own_account()`, which can only delete the caller. What was left was the
policy: the endpoint, its confirmation, the order of the Kinde call relative to
the response, what the user is told, export, and where "in fact" stops.

Working it exposed a gap in ADR 0014 step 3. The outbox row was removed as soon
as Kinde's delete succeeded, but an already-issued access token stays valid for
up to 15 minutes (ADR 0015). A request carrying that token after the row was
removed would find the subject in neither `users` nor the outbox, and
`resolve_user` would create a fresh, empty mirror row for a deleted account.

## Decision

### 1. Hard and immediate, with no grace period

Deletion is a hard delete, effective at commit. There is no soft-delete state, no
`deleted_at`, no scheduled purge and no self-serve undo.

A grace period would keep the data on purpose. It would need a state that every
read path and RLS policy respects, a purge job with its own failure mode, and an
answer to what JIT does with a returning subject. Mistakes are caught before the
delete (confirmation and export first), not undone after it.

**Neon's restore history is the only recovery, and it is bounded:** 6 hours on
the Free plan, capped at 1 GB of change history. An operator restore inside that
window is possible by hand. It is not a feature, and it is recorded here as the
known limit of "in fact".

### 2. The endpoint: `DELETE /v1/account`

- Authenticated like every other route (ADR 0015).
- **The body must be `{"confirm": "delete-account"}`**, or the response is
  `422 invalid`. This guards against client bugs, such as a stray call or a retry
  loop on the wrong route. It is not a defence against an attacker.
- **No re-authentication.** A token holder can already wipe every save with
  ordinary delete batches, so deletion adds no destructive power. The credential
  is a bearer header, so cross-site request forgery does not apply. Kinde
  documents no `auth_time` claim in the access token, so a freshness check
  could not be verified anyway.
- The typed-confirmation friction belongs to the client's account screens
  (ticket 32 and the client map).
- **The refusal's kind is `malformed`, not `invalid`** (server v1 ticket 14).
  ADR 0032 §1, which came later, keeps `invalid` for the `BatchResult`
  outcome and gives every request that is a client bug, not a user conflict,
  `422 malformed` with the error envelope. A missing confirmation is that
  kind of request. Any body other than an object whose `confirm` is
  `"delete-account"` gets it, and nothing is deleted.

### 3. The sequence

1. **One transaction:** `delete_own_account()` deletes the `users` row named by
   `app_user_id()`, so the cascade removes every user table, snapshots included.
   It also inserts `(subject, requested_at)` into `pending_identity_deletions`.
   **Commit.** The data is now gone.
2. **Best-effort Kinde delete, inside the request:** `DELETE /api/v1/user` with a
   timeout of about 5 seconds, using the API's Management API credential
   (ADR 0016). On success, set the outbox row's `identity_deleted_at = now()`.
   On failure or timeout, leave it null for the sweep.
   *As built (server v1 ticket 14):* `delete_own_account()` returns the
   deleted subject, or null if the account was already gone, in which case
   there is no Kinde call. It also deletes the account's `rate_counters`
   rows, which are keyed by `users.id` and have no foreign key (ADR 0023 §9).
   The Kinde success is recorded through `record_identity_deleted(subject)`,
   a definer function granted to `app`, since the `users` row is gone by
   then. It only sets a null `identity_deleted_at`, so it never moves the
   sweep's purge clock. The 5-second timeout covers the token mint and the
   delete together. Without the Kinde config (`KINDE_URL`,
   `KINDE_CLIENT_ID`, `KINDE_CLIENT_SECRET`), the call is skipped as if
   Kinde had failed. A failure is logged with kind `kinde`, or `outbox` if
   recording it failed, and the `users.id`, never the subject.
3. **Respond `204` either way.** "Your data is deleted" is true from the commit.
   A Kinde outage must not make a completed deletion look like it failed.
4. A failure before or during the commit is an ordinary `5xx` that changed
   nothing, so retrying is safe.

The Kinde call is not left to the sweep. If it were, every deleted identity would
linger for up to 24 hours, and a user signing up again with the same email would
get a puzzling `401` all day. In the request, that is the rare failure case.

### 4. The outbox outlives the token

The outbox is now:

```sql
create table pending_identity_deletions (
  subject             text primary key,
  requested_at        timestamptz not null,
  identity_deleted_at timestamptz          -- null until Kinde confirms the delete
);
```

- `resolve_user` returns null (and so `401`) for **any** subject in the outbox,
  whatever `identity_deleted_at` holds. This is unchanged from ADR 0016.
- **The sweep removes a row only when `identity_deleted_at < now() - interval
  '17 minutes'`**, which is the access-token lifetime plus skew (ADR 0015). It
  retries the Kinde delete for rows where `identity_deleted_at` is null, and sets
  the column when the delete succeeds.
- So **a request carrying a pre-deletion token always gets `401`**, and can
  never mint a mirror row for a deleted account. A retry of `DELETE /v1/account`
  after the commit gets `401`, which the client treats as signed out.
- **If the access-token lifetime changes, this interval changes with it.** The
  two belong in one config value.

An edge that is accepted: if the Kinde call fails, the user's next sign-in on the
same email gets `401` until the sweep clears the identity, which takes 24 hours
at most. The client shows that as signed out.

### 5. What the user is told

- **No email.** The mirror stores no address, so sending one would mean keeping
  personal data alive past the deletion, in our process and in Resend's logs.
  That works against "in fact", and ADR 0017 builds no application mail path in
  v1. Whether Kinde sends its own mail on user deletion is a configuration check
  for when Kinde is set up: switch it off or accept it.
- The client shows a final "your account and its data have been deleted" screen
  and returns to local mode.

### 6. Export first: offered, not required, and a client loop

- **"Export everything" is a client loop**: `listSaves`, then for each save
  `loadSave` and the existing JSON serialisation (ADR 0009: export has no
  endpoint). Whether that produces one file or one file per save is the
  client's choice. **No server route is added.** The storage cap bounds the
  total.
- The deletion dialog's first step offers it. Declining does not block
  deletion.
- **"Everything held on the server" means the user's saves.** Snapshots are
  left out: they are an undo buffer the client writes, derived from save data
  the export already contains. Kinde's identity data (email, sign-in records) is
  Kinde's to hold and delete. A request for it would go through Kinde's own
  export, run by the author.

### 7. Where "in fact" stops

**No copy we control outlives the deletion except on these stated, bounded
windows:**

| Where | What | Window |
|---|---|---|
| Neon restore history | everything | 6 h (Free plan), then gone |
| Kinde | email, sign-in records | up to 24 h after our commit (sweep) |
| Cloud Logging | pseudonymous ids only (rule below) | 30 days by default, but nothing personal |

- **The logging rule:** request logs may carry the `users.id` UUID and error
  `kind`s. They **never** carry the Kinde subject, an email address, or any
  request or response body (save content, player names). Once the mirror row is
  gone, the UUID points to nothing, so log retention keeps no personal data.
- **The client drops its in-memory remote save on `204`** and never converts it
  into a local save, which would quietly restore what the user just deleted.
  Only an explicit export survives.
- Resend's logs of Kinde's auth mail belong to ADR 0012's and ADR 0017's
  decisions, not to deletion.

### 8. Deletion on Kinde's hosted pages

ADR 0014 switches it off where Kinde allows it. If it cannot be switched off, a
hosted self-deletion reaches us through the `/v1/identity-events` webhook or the
sweep, both calling `delete_user_by_subject`, with the same outcome up to 24 hours
later. That makes it a configuration check, not a design question.

## Alternatives considered

- **Soft delete with a 7- or 30-day grace period.** Rejected for section 1's
  reasons: it keeps data on purpose, adds a state that every read path must
  respect, and needs a purge job.
- **Re-authentication via Kinde's `prompt=login`.** Rejected: it costs an extra
  hosted round-trip, rests on a claim that cannot be verified, and protects
  against nothing a token holder cannot already do.
- **Leaving the Kinde call entirely to the sweep.** Rejected: a 24-hour
  identity linger on every deletion, not just on failures.
- **Making the response wait for Kinde's success.** Rejected: a Kinde outage
  would report failure for a deletion that had already happened.
- **Removing the outbox row on Kinde's success** (ADR 0014 as written). Rejected:
  it reopens JIT for a still-valid token. See *Context*.
- **A deletion confirmation email.** Rejected in section 5, as in ADR 0017.
- **A server-side "export everything" route.** Rejected: the client already
  holds a serialiser for each save, and a route would duplicate it on the
  server.

## Amendments

- **ADR 0009, endpoint table:** add `DELETE /v1/account` (body
  `{"confirm": "delete-account"}`) → `204`, with `422` for a missing or wrong
  confirmation. Its *Export has no endpoint* line now covers every-save export
  too, as a client loop.
- **ADR 0014, step 3:** "on success remove the outbox row" becomes "on success
  set `identity_deleted_at`". The row is removed by the sweep only once the
  token lifetime plus skew has passed (section 4). The outbox gains the
  `identity_deleted_at` column.
- **ADR 0016, function table:** `delete_own_account()`'s "full semantics are
  ticket 11's" is defined by section 3 here. The sweep's outbox retry helpers
  follow section 4's two cases, retrying a null `identity_deleted_at` and
  purging after 17 minutes.

## Consequences

- **The shared package** gains `DeleteAccountRequest`
  (`{confirm: "delete-account"}`). There is no new error kind, since `422
  malformed` (ADR 0032, see section 2) and `401 unauthenticated` already
  exist. Until the package ships the schema, the server checks the body
  itself.
- **The client** (via the client map and ticket 32) owns the deletion dialog
  with its export-first step and typed confirmation, the every-save export
  loop, the final screen, and dropping the in-memory remote save on `204`.
- **The data export path** leaves the map's open items: it is the client loop
  above.
- **Configuration checks for when Kinde is set up:** whether Kinde mails the
  user on deletion, and whether hosted self-deletion can be switched off.
- **Tests (ADR 0016's CI database):** `delete_own_account` removes every user
  table's rows for the caller only. `resolve_user` returns null for an outbox
  subject both before and after `identity_deleted_at` is set. The sweep keeps a
  row younger than 17 minutes past `identity_deleted_at`.
- **Nothing was provisioned.**
