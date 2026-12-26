# ADR 0009 — The API endpoint surface, its versioning and conventions

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/12-api-endpoint-surface.md`
Builds on: ADR 0006 (conditional writes, row versions and batch idempotency),
ADR 0007 (the storage interface contract), ADR 0008 (no import endpoint);
client ADR 0003 (the `outdated` kind).
**Amends ADR 0001 and ADR 0007**: see *Amendments*. Its snapshot rows were
themselves amended by client ADR 0004 (snapshots and single-step undo) before
merge.

## Context

ADR 0007 fixed the granularity: one endpoint per storage-interface operation, a
save read as one nested document, and writes as ADR 0006 batches, with no
domain commands. What it left here is the enumeration and the conventions:
paths, status codes, the error body, versioning, and three things handed on:

- from ADR 0006, the wire shape of a refusal, and how the cross-save
  active-save switch is exposed and whether it is conditional;
- from client ADR 0003, a way for the API to say "this client is too old",
  which the client maps to `outdated`.

The client and the API deploy separately, so at run time a browser can be a
different build from the API it calls.

Out of this contract: sessions, the auth lifecycle and the CORS policy, which
belong to the cross-origin session model and the identity provider decision.
This surface assumes only that a request carries a session.

## Decision

### 1. Resource paths under `/v1`

Plain JSON over HTTP:

| Interface operation | Method and path | Request → response |
|---|---|---|
| `listSaves` | `GET /v1/saves` | → `SaveSummary[]` |
| `loadSave` | `GET /v1/saves/{id}` | → `LoadedSave`, with `ETag: "<revision>"` |
| `isCurrent` | `HEAD /v1/saves/{id}` + `If-None-Match` | → `304` current, `200` stale; no body |
| `createSave` | `POST /v1/saves` | `{batch_id, document}` → `BatchResult` |
| `deleteSave` | `DELETE /v1/saves/{id}` + `If-Match` | → `204` (section 5) |
| `setActiveSave` | `PUT /v1/active-save` | `{save_id}` → `204` (section 4) |
| `applyBatch` | `POST /v1/saves/{id}/batches` | `Batch` → `BatchResult` |
| `getSnapshot` | `GET /v1/saves/{id}/snapshot` | → `Snapshot`, or `null` |
| `checkCapacity` | `POST /v1/capacity-check` | `{bytes}` → `204` or `507` |
| — (ADR 0011) | `GET /v1/wake` | → `204`; unauthenticated, wakes Cloud Run and Neon |

- **The revision check is HTTP's own.** The save's `revision` is its `ETag`, so
  the check the client makes on every tab focus is a body-less `HEAD`.
- **Routes are distinct in logs**, and to any later rate limit.

Rejected: a single RPC endpoint, which makes every request look alike in Cloud
Run's logs; and tRPC-style typing, which adds little now that the wire types
live in the shared package, and would tie the still-open framework choice to it.

### 2. A real status for every case, a typed body every time

| Case | Status | Body |
|---|---|---|
| `applied` | `200`; `201` for `createSave` | `BatchResult` |
| `conflict` (`stale`/`gone` rows) | `409` | `BatchResult` |
| `invalid` (the package's per-row rejections) | `422` | `BatchResult` |
| `unauthenticated` | `401` | error envelope |
| a save that is missing **or not the user's** | `404` | error envelope, identical for both |
| precondition missing (section 5) | `428` | error envelope |
| body over the limit | `413` | error envelope; the client maps it to `full` |
| `outdated` (section 3) | `426` | error envelope |
| `full` | `507` | error envelope |
| transient | `5xx`, timeout, network | never trusted |

- **The error envelope** is `{ "error": { "kind": "<kind>", "message": "<for logs>" } }`.
  The client switches on `kind`, never on prose, and writes its own
  user-facing words.
- **`409` and `422` carry a `BatchResult` as a value.** The remote
  implementation returns it exactly as the local one would; to the application
  they are outcomes, not exceptions (ADR 0007).
- **A replayed batch key returns the stored response with its original
  status**, so a retry after a lost response cannot be told from the first
  answer.
- **Missing and not-yours are the same `404`**, so save ids cannot be probed.
  Inside a batch, a create on someone else's id stays `422` with nothing
  revealed (ADR 0006).
- **Anything unmapped is `unavailable`**: a front-end `502`, a proxy's HTML
  error page.

Rejected: `200` for everything. Cloud Run's logs, uptime checks and later
alerting count errors by status, and an all-`200` API looks healthy while
refusing every write.

### 3. Versioning: the wire, not the package

- **The shared package exports `WIRE_VERSION`**, an integer bumped **only when
  the shape of a request or response changes**. The client sends it on every
  request as `FMSP-Wire: <n>`.
- **The API accepts `min_supported ≤ n ≤ its own`.** Each release sets
  `min_supported` deliberately, in code.
- **Too old, or the header missing** → `426` with kind `outdated`. The client
  blocks with a reload prompt (client ADR 0003). `426 Upgrade Required` is the
  nearest standard meaning, and the `kind` makes it unambiguous.
- **Newer than the API** (a rolled-back API, or a wire change shipped in the
  wrong order) → `503` with kind `unavailable`. The client holds and retries,
  which resolves itself once the API catches up. It must not be `outdated`,
  because reloading cannot fix it.
- **A wire change ships the API first**, expand-then-contract: accept old and
  new, then raise `min_supported` a release later. A wire change cannot be
  client-only, since the API must understand the new shape.
- **Client-only hotfixes deploy freely, package patches included.** A new
  validator, catalogue entry or message bumps the package version but not
  `WIRE_VERSION`.
- **`/v1` changes only for a break the header cannot express.**

The residual gap is a client running a *looser* validator than the API. The
API's re-validation refuses with `422`, the client reloads, and the user is
told the change was not saved. That is safe, and it is the backstop working as
designed. The shared repo's CI, which already checks both consumers pin one
version, can flag a release the API has not yet adopted.

Rejected: sending the shared package's version. Any client hotfix that bumped
the package would read as "newer than the API" and fail for every user until
the API redeployed.

The header triggers a CORS preflight, which the API is subject to anyway:
`api.<domain>` is cross-origin (ADR 0005), and JSON bodies and the auth header
already need one. A long `Access-Control-Max-Age` covers it.

### 4. The active save is its own table; the switch is unconditional

`is_active` was a column on `saves`, and `set_row_version()` fires on every
update of a versioned row. Switching saves therefore bumped the `version` of
**both** save rows, so another device's next edit to either save's own fields
was refused as `stale` by a conflict that never touched its content.

The pointer moves out:

```sql
create table active_saves (
  user_id uuid primary key,           -- FK to the user table, on delete cascade
  save_id uuid not null,
  foreign key (save_id, user_id) references saves (id, user_id) on delete cascade
);
```

- **The switch writes only this row**, so no save `version` or `revision`
  moves.
- **"One active save per user" is the primary key**, replacing the partial
  unique index. The composite FK keeps the pointer inside the user's own
  saves, as the active club and season pointers are kept.
- **Deleting the active save cascades the pointer away.** The client then picks
  one, as it does on first sign-in.
- **`PUT /v1/active-save` is unconditional, last-write-wins and idempotent.**
  It is a preference about which save opens first, not data, so a conditional
  write would only produce conflicts nobody cares about. It carries no batch
  key, because a repeat is harmless.
- **`SaveSummary` reports `is_active`** as a read-only flag derived from the
  pointer. `Save` no longer carries it. A local save is always active.

Rejected: exempting `is_active` from the version trigger. It is smaller, but it
puts a special case into the one function every conditional write depends on.

### 5. Deleting a save is conditional on its revision

A delete cascades through the whole graph. A device showing a save last loaded
on Tuesday must not delete a week of work done since on another device.

- `DELETE /v1/saves/{id}` with `If-Match: "<revision>"`.
- **Matches** → deleted, `204`.
- **Moved** → `409` with kind `conflict` and the current revision. The client
  reloads and asks again ("this save has changed since you opened it"), and a
  second confirm sends the fresh revision.
- **No `If-Match`** → `428`, so a client bug cannot fall back to an
  unconditional delete.
- **Already gone, or not yours** → `404`, which the client treats as done. A
  retried delete is harmless without a batch key.

*Amended by server v1 ticket 10*: the `409` body is
`{ "outcome": "conflict", "revision": <n> }`, the shared package's
`deleteSaveConflictSchema`, not an error envelope with kind `conflict`. It is
`deleteSave`'s `conflict` outcome as a value, as §2 treats a batch's `409`, but
it is not a `BatchResult`: a delete has no `batch_id` and no rows. The response
also carries the current revision as its `ETag`.

*Amended by server v1 ticket 10*: `If-Match` compares tags weakly. `W/"<n>"`
matches revision `n` as `"<n>"` does, and a list matches if any tag in it
does. RFC 9110 §13.1.1 asks for strong comparison, but a revision names
exactly one state of the save, so a weak tag for it is no less exact. The
client takes the revision from the loaded body, while a proxy that compresses
the response may weaken the `ETag` it passes on. `If-None-Match` on `GET` and
`HEAD` already compares weakly, as RFC 9110 allows, so both checks read tags
one way. `*` names no revision: it would make the delete unconditional, so it
is `428`, as is a tag not shaped like a revision.

### 6. Conventions

- **No snapshot is `200` with `null`**, not `404`, which already means "missing
  or not yours".
- **Export has no endpoint.** The client serialises the `LoadedSave` it holds,
  and local mode exports the same way.
- **No pagination.** `listSaves` returns every summary; the storage cap bounds
  how many there are.
- **`created_at` and `updated_at`** are ISO 8601 with offset and display-only.
  **`version` and `revision`** are JSON numbers, far below 2⁵³ in practice.
- **`Cache-Control: no-store` on every response.** The data is private; the
  `ETag` serves the revision check, not HTTP caches.
- **A body limit below Cloud Run's 32 MiB**, tied to the storage cap. Over it is
  `413`.
- **`checkCapacity` takes `{bytes}`**, the UTF-8 length of the document's JSON.
  It is advisory: `createSave` enforces the cap itself, so a client that lies
  gains nothing. The cap's value is not decided here.
- **There is no restore endpoint** (client ADR 0004). An undo is an ordinary
  `POST …/batches` built by the client, carrying `consume_snapshot: true`, so it
  takes the batch's `batch_id`, conditional writes, Group B re-validation and
  `applied_batches` record without a second code path. The handler deletes the
  snapshot row in the batch's transaction.
- **A snapshot is a record the client writes**, not state the server captures.
  A batch that takes one carries `snapshot: Snapshot` (the shared package's
  type); the handler validates it (Group A shape, Group B ids against the save
  as the batch leaves it) and upserts the save's one JSONB row in the same
  transaction. A batch may not both take and consume a snapshot.
- **JSON only**, `Content-Type: application/json`, with compressed responses.

### 7. The request path

In order, each step answering before the next runs:

(`/v1/wake` runs step 1 then its handler, skipping the rest; ADR 0011.)

1. CORS, per the session model's policy.
2. **The `FMSP-Wire` check**, before auth, so an outdated client is told
   `outdated` rather than `401` and a reload fixes it.
3. The session → `401`.
4. The body limit → `413`.
5. Parsing and **Group A** (shapes, vocabularies) → `422`.
6. **Group C**: ownership → `404`; the storage cap → `507`.
7. **One transaction**:
   1. claim the batch key, replaying a stored response if it exists;
   2. apply the conditional writes, refusing with `409` on any mismatch;
   3. re-validate **Group B** against the save as the batch leaves it → `422`;
   4. bump the save's `revision`;
   5. store the response with the key.

*Amended by ADR 0015*: step 1's CORS policy is defined there, and
`Access-Control-Expose-Headers: ETag` is added so the SPA can read
`loadSave`'s `ETag` across origins.

## Amendments

- **ADR 0001.** `saves.is_active` and its partial unique index
  `unique (user_id) where is_active` are removed. The active save is
  `active_saves` (section 4), one row per user, keyed by `user_id`, with a
  composite FK `(save_id, user_id) → saves (id, user_id) on delete cascade`.
- **ADR 0007.** `deleteSave(saveId)` becomes `deleteSave(saveId, revision)`,
  and its result gains a `conflict` outcome when the revision has moved. The
  local implementation makes the same check, which covers two tabs. Client ADR
  0002, the full record of the interface, needs the matching amendment line.
- **ADR 0007, snapshots** (from client ADR 0004). `restoreSnapshot` is removed
  from the interface; restore is an `applyBatch` with `consume_snapshot`.
  `getSnapshot` returns the full `Snapshot` record rather than a
  `SnapshotSummary`. "The handler takes the snapshot blob" becomes "the handler
  stores the snapshot record the batch carries".

## Consequences

- **The shared package** gains `WIRE_VERSION`. It drops `is_active` from
  `saveSchema` and adds it to `SaveSummary`. `deleteSave`'s signature and
  result change with it. The error-envelope `kind`s are the `StorageError`
  kinds already there.
  It also gains the `Snapshot` record and its validators, `snapshot` and
  `consume_snapshot` on `Batch`, and drops `SnapshotSummary` (client ADR 0004).
- **Uploading a local save on sign-up (ticket 13)** builds on `POST
  /v1/capacity-check` then `POST /v1/saves`, under one batch key, and clears the
  local copy only after `201`.
- **The session model (ticket 06)** owns step 1 and the auth header, and sets
  `Access-Control-Max-Age` and an allowed-headers list that includes `FMSP-Wire`
  and `If-Match`.
- **`active_saves` is user-owned**: it takes the owner-only RLS shape (ticket
  08), and joins ticket 26's list if users leave Postgres.
- **Both deploy pipelines** carry the rule that a `WIRE_VERSION` bump ships the
  API first.
- **The storage cap's value** and the body limit tied to it remain open.
- **Nothing was applied.** This effort produces decisions.

## Amended by

- **ADR 0022 (the storage cap and body limits)**: the cap is 10 MiB of
  document bytes and at most 3 saves per account. It leaves step 6, which keeps
  only ownership, and is enforced in step 7 after `lock_account()`, beside
  Group B, by `507` and a rollback. `507`'s envelope gains `reason`
  (`save_count` or `bytes`), and `checkCapacity` answers from the server's own
  measure. The body limit is 12 MiB for the API group and 64 KiB for identity
  events. The open items in §6 and *Consequences* are closed.
- **ADR 0023 (rate limiting)**: §2 gains `429` with kind `rate_limited`, plus
  `reason`, `scope` and `Retry-After`. It shipped without a `WIRE_VERSION`
  bump, since no client had called the API yet.
  §7's path gains per-account count limits after the session and before the
  body limit, and byte budgets for `applied_batches` and full-save reads inside
  the transaction.
- **ADR 0032 (malformed requests, and validation after the claim)**: §2's table
  gains `malformed` → `422`, error envelope, for a body that is not a JSON
  object or has no usable `batch_id` or `save_id`. §7's step 5 keeps only that
  shape check. Groups A and B move into step 7, after the claim and before the
  writes, so a reused key is always `key_reused` and a landed request always
  replays its stored response.
- **ADR 0033 (applyBatch judges the end state before any SQL)**: §7's step 6
  ownership check moves inside the transaction, after the claim, so a reused
  key on a missing save is `key_reused`. Group B runs on the end state computed
  in memory, before the writes, as the local store runs it.
- **Server v1 ticket 10 (conditional save delete)**: §5's `409` body is
  `{outcome: "conflict", revision}`, the shared package's
  `deleteSaveConflictSchema`, rather than an error envelope. `If-Match`
  compares tags weakly, like `If-None-Match`, and `*` or a tag not shaped like
  a revision is `428`.
- **Client ADR 0031 (the saves page), 2026-12-21**: `SaveSummary` gains `name`,
  `edited_at`, and the active club's name and active season's label, the season
  null when the club has none. This and `saves.name` are a `WIRE_VERSION` bump,
  and the API's minimum moves with it. `listSaves` keeps its order, oldest
  first. The client now calls `PUT /v1/active-save` after a save has loaded, not
  before.
