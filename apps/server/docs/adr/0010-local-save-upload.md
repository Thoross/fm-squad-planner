# ADR 0010 — Uploading a local save: retries, recovery and verification

Status: Accepted
Date: 2026-11-10
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/13-local-save-upload-on-signup.md`
Builds on: ADR 0006 (batch idempotency), ADR 0007 (the storage interface),
ADR 0008 (fresh ids on import), ADR 0009 (the endpoint surface).
**Amends ADR 0006 and ADR 0009**: see *Amendments*.

## Context

The upload is the one transition between local and account mode. Earlier
decisions already fix most of it:

- It is **prompted, not automatic**. Declining keeps the local save live, and
  the prompt can be offered again.
- It is the ordinary path: `POST /v1/capacity-check`, then `POST /v1/saves`
  (`createSave`) under one batch key, in one transaction (ADR 0009, step 7).
  A failure leaves nothing on the server.
- The client clears its local copy only after `201`.
- Snapshots are not uploaded. Local `version`s are discarded, because every row
  is a create.
- An account that already has saves just gets another one. The ids were minted
  in this browser, so there is no merge and nothing collides.

What was left is what happens when the outcome is unknown, and when
verification fits in. One hazard sits in that gap and was not closed by
anything already decided.

**The replay hazard.** The upload commits, but the response is lost. The client
sees a transient failure and, following "a failed upload leaves the local save
live", lets the user keep editing. A later retry uses the same `batch_id`, as
ADR 0006 requires. The server finds the key and replays the stored `201`
without reading the body, so the client deletes its local copy and every edit
made since the first attempt is lost. That is exactly the anti-goal: *a
local-only user losing their saves when they create an account.*

## Decision

### 1. A batch key is bound to its body (all batches)

`applied_batches` also stores `request_hash`, a SHA-256 of the canonical
request body. On a repeated `batch_id`:

- **Same hash** → replay the stored response with its original status, as
  before.
- **Different hash** → `422` with kind `key_reused`. Nothing is written or
  replayed.

`key_reused` is always a client bug, never a user conflict. This turns the
replay hazard from silent loss into a loud error, on every write path rather
than just the upload. It is the usual rule for idempotency keys elsewhere.

### 2. An unchanged save is resumed; a changed one is re-keyed

An upload is **in doubt** from the moment it is sent until a definite answer
arrives: `201`, `409`, `422`, `507`, `403` or `426`. A transient failure (a
`5xx`, a timeout or a network error) leaves it in doubt.

- **Before sending**, the client writes a pending-upload record: the account,
  the save id, the `batch_id` and the save's local `revision` (client ADR
  0010). Writes are refused only while a request is actually in flight.
- **The save becomes editable again** when the outcome is unknown. Nobody is
  locked out of their save while offline.
- **On resume, if the revision is unchanged**, `createSave` is replayed with
  the stored `batch_id`, so a landed attempt replays its `201`.
- **If the revision has moved**, the next upload **mints fresh ids and a fresh
  `batch_id`** (as import does, ADR 0008). It can never replay the old
  response, so the edits are uploaded rather than deleted.

The worst outcome is the same save twice on the account, never a lost one. The
body hash in section 1 backstops this: a client bug that reuses the old key
with the edited body gets `key_reused`, not a replay.

Rejected: freezing the local save until the outcome is known. It avoids the
duplicate, but it can lock a user out of their only copy for as long as they
are offline.

### 3. A purged key: `409` on the save root means "already uploaded"

ADR 0006 purges batch keys after 24 hours. If a pending upload is retried after
that, nothing is replayed. The create runs again and meets its own rows, and
ADR 0006 answers `409` with the save row tagged `stale`.

On `createSave`, a `409` where **the save root itself** is `stale` means an
earlier attempt of this upload landed. Save ids are minted in this browser, and
import always mints fresh ones (ADR 0008), so no other path can put this id on
this account. The client loads the server save and then clears its local
copy. This applies only to an unchanged save (section 2), so the server copy
is at least as new as the local one.

- **No server change.** ADR 0006 already returns the user's own stale row.
- Rejected: a longer purge window for uploads. Any finite window leaves the
  same gap, just more rarely.
- Rejected: making `createSave` idempotent on the save id on the server. It
  would accept a buggy or tampered re-create as success.

### 4. A pending upload belongs to the account that started it

On a shared browser, account A's upload can land with its response lost. A
signs out, and the local save stays. If account B then uploads it unchanged,
the create meets A's ids and gets ADR 0006's opaque `422`, every time.

- **Only the account that started an upload resumes it.** Section 3's adoption
  rule applies only under that account.
- **Any other account re-keys.** If the pending record names a different
  account, the upload mints fresh ids and a fresh `batch_id`, as in section 2,
  whether or not the save has changed. It can then never collide with a copy
  that landed elsewhere. The worst outcome is the same save in two accounts,
  never a lost one.
- The opaque `422` on foreign ids is unchanged. A correct client never sends
  foreign ids.

### 5. Verification comes before the upload

- **The upload is offered only once the account is verified.** Until then the
  user stays in local mode, and the save stays live and editable. Nothing waits
  anywhere in between.
- **The API accepts only a verified identity** at step 3 of ADR 0009's request
  path. An unverified one gets **`403` with kind `unverified`**. It is not a
  `401`: the session is valid, so signing in again would loop. The upload module
  reads `unverified` as "not yet": local stays live and the prompt waits.
- Whether an unverified user is issued a session at all is the identity
  provider's concern (ticket 27). This rule holds either way.

### 6. The cap is checked before the local copy is touched

The earlier constraint said "before the account is created". That was written
for the automatic upload, where creating an account moved the save, and under
the prompted flow it can't be met. A `507` after the account exists loses
nothing, and the preflight needs the user's existing usage, so it must be
authenticated.

The rule becomes: **the cap is checked before the local copy is touched.**
`POST /v1/capacity-check` runs when the user accepts the prompt, after
verification. `createSave` still enforces the cap itself. On `507` from either
call, the local save stays live.

### 7. `createSave` does not set the active save

After `201`, the client calls `PUT /v1/active-save` for the uploaded save. That
call is unconditional and idempotent, so if it fails, the worst case is opening
a different save first. `createSave` stays a pure create.

## Amendments

- **ADR 0006.** `applied_batches` gains `request_hash bytea not null`. A
  repeated key replays only when the hash matches. Otherwise it is `422`
  `key_reused` and touches nothing.
- **ADR 0009, section 2.** The status table gains two rows: `unverified` →
  `403`, error envelope; and `key_reused` → `422`, error envelope. Section 7,
  step 3 accepts only verified identities. Step 7.1 compares the hash before
  replaying.

## Consequences

- **The shared package** gains the kinds `unverified` and `key_reused`, and a
  canonical serialisation the client and the API hash identically.
- **Client ticket 12** (account creation prompting the upload) consumes:
  - the pending-upload record, with resume-if-unchanged and
    re-key-if-changed;
  - the `409` adoption rule;
  - re-keying when the pending record names another account;
  - offering the upload only after verification;
  - the `unverified` and `507` mappings.
  Client ADR 0010 already records most of this. The cross-account re-key is
  the one rule it lacks.
- **Ticket 27** must leave the API a way to read verification from the
  identity, whatever the provider.
- **The storage cap's figure** and the body limit tied to it remain open.
- **Nothing was applied.**

## Amended by

- **ADR 0014 (Kinde as the identity provider).** Section 5's open point,
  whether an unverified user is issued a session at all, is answered: no. Kinde
  verifies by code during sign-up, before it issues a token. 0014 records this
  as an assumption with a fallback. `403 unverified` stays.
