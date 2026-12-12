# ADR 0022 — A 10 MiB, three-save cap per account, measured in the transaction, and 12 MiB bodies

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/35-storage-cap-and-body-limit.md`
Builds on: ADR 0001 and ADR 0002 (the eleven save-document tables, each
carrying `user_id`), ADR 0003 (Neon Free, 1 GB per project), ADR 0009 (the
request path, `checkCapacity`, `413` and `507`), ADR 0010 (the sign-up upload
checks the cap first), ADR 0016 (the `app` role and `SECURITY DEFINER`
functions), ADR 0020 (route groups and Hono's `bodyLimit()`), ADR 0021 (the
cap measures document bytes, not snapshots).
**Amends ADR 0009, ADR 0016, ADR 0020 and ADR 0021**: see *Amendments*.

## Context

The design note asks for "a modest per-user storage cap, since signup is
public. A figure generous enough that no real user meets it, present so that
abuse cannot run unbounded." ADR 0009 placed the cap in Group C, before the
transaction, as `507`. It also tied a body limit below Cloud Run's 32 MiB to the
cap, as `413`. Neither figure was set. ADR 0021 fixed the measure as save
document bytes, with snapshots excluded.

**What a save weighs.** Synthetic saves built from the shared package's entity
shapes (`0.3.0`) and measured as UTF-8 JSON:

| Save | Document bytes |
|---|---|
| Typical: 1 club, 5 seasons, 45 players, 2 formations, short notes | ~100 KiB |
| Large: 1 club over 20 seasons, 90 players, 4 formations, 300-char notes on every row | ~0.5 MiB |
| Huge journeyman save: 6 clubs × 5 seasons, 90 players each, 500-char notes | ~1.9 MiB |
| Absurd: 10 clubs × 10 seasons, 150 players, 8 formations, 1,000-char notes | ~11 MiB |

Players belong to a club, not a season, so a long career grows slowly: mostly
transfer plans. Notes text is what inflates a save.

**Two structural facts.** First, saves are stored relationally, so there is no
stored document whose length the server can read. Second, a batch is a delta:
its effect on size is unknown until it has been applied. So a cap checked
before the transaction can only be enforced on `createSave`, and a small save
could then grow without bound through batches.

## Decision

### 1. The cap is per account: 10 MiB of document bytes, and at most 3 saves

- **Per account, summed across every save.** A per-save cap bounds nothing
  while the save count is open.
- **At most 3 saves per account.** This is a product change to the design
  note, which said account mode holds "any number of saves". "Multiple saves
  are the reason to sign up" still holds, since local mode holds one.
- **10 MiB.** Three huge journeyman saves come to ~5.7 MiB, so the worst
  realistic account fits with ~75% headroom. Only the absurd save is refused.
- **The database ceiling is stated, not hidden.** 10 MiB is 1% of Neon Free's
  1 GB, so about 100 accounts at the cap would fill prod. Typical accounts at
  100–300 KiB leave room for thousands. The cap bounds each account, not how
  many accounts exist. Mass sign-up is for rate limiting, Kinde's verification
  and its MAU ceiling.

Rejected: 25 MiB, which buys margin nobody can use with 3 saves and lets only
about 40 capped accounts fit. Also rejected: 5 MiB, which fits three huge saves
with almost no margin.

### 2. The account is measured in the transaction, after the writes

```sql
select coalesce(sum(octet_length(row_to_json(t)::text)), 0)
from <each of the eleven save-document tables> t
where t.user_id = app_user_id();
```

- **The tables measured** are `saves`, `clubs` and `seasons` (ADR 0001), and
  the eight user tables of ADR 0002. **Not measured**: `snapshots` (ADR 0021),
  `active_saves`, `applied_batches`, `save_revisions` and the identity tables.
- **When.** After the batch's writes, next to the Group B re-validation (ADR
  0009 step 7.3), so it sees the account as the batch leaves it. RLS confines
  the scan to the user's own rows: at most ~10 MiB, typically ~100 KiB.
- **The refusal.** `507` and a rollback, **only if** the account is over
  10 MiB **and** larger than before the batch. The "before" figure is the same
  query run before the writes. A shrinking edit is therefore always accepted,
  so an account left over the cap (for instance, if the figure is ever lowered)
  can trim its way back.
- **Pure-delete batches skip the measurement.** They cannot grow an account.
  The same goes for `deleteSave`.
- **`createSave`** is measured the same way, after its writes.

**The measure is the server's own.** It is Postgres's JSON of each row, not the
client's `JSON.stringify` of the document. The two differ by a few percent:
number and timestamp formatting, and the document's envelope keys. Against a
10 MiB figure that is noise, but it means `checkCapacity {bytes}` is a close
estimate rather than the identical figure ADR 0021 described.

Rejected:

- **A running counter on `saves`**, adjusted per written row. FK cascades
  change rows the handler never sees, so the counter drifts and needs a
  reconciliation job.
- **Measuring only `createSave` and row-creating batches.** An update to notes
  grows a save too, so the cap leaks.

### 3. `checkCapacity` asks the server's measure

`POST /v1/capacity-check {bytes}` answers `204` or `507`:

- `507` `save_count` if the account already holds 3 saves;
- `507` `bytes` if the account's measured total plus `bytes` exceeds 10 MiB;
- `204` otherwise.

It stays advisory (ADR 0009): `createSave` enforces both limits itself.

### 4. One refusal kind with a reason

```json
{ "error": { "kind": "full", "reason": "save_count", "message": "…" } }
```

- **No new `StorageError` kind.** `full` already means "this account can hold
  no more", and the client's remedy is the same for both limits: export or
  delete.
- **`reason` is `save_count` or `bytes`**, so the client can say which limit
  applies: "you have 3 saves" reads differently from "this account is out of
  space". It is present on every `507` from `createSave`, `applyBatch` and
  `checkCapacity`.
- A `413` still maps to `full` (ADR 0009). It carries no `reason`, and the
  client treats it as `bytes`.

### 5. One account's growing writes are serialised by `lock_account()`

Both limits read and then decide. Two concurrent requests could each see 2
saves, or each see 9.5 MiB, and both commit. Constraints and RLS do not stop
that, so:

- **`createSave` and every measured batch first call `lock_account()`**, in
  their transaction. Pure-delete batches and `deleteSave` do not.
- **`lock_account()`** is a `SECURITY DEFINER` function under ADR 0016 §2's
  rules. It runs `select 1 from users where id = app_user_id() for update`
  and returns nothing. Granted to `app` only.
- **Why a function.** ADR 0016 gives `app` no grants on the identity tables.
  The function keeps that true, and exposes a lock, not a read.
- **The cost is negligible.** One person rarely sends two concurrent writes.
  The `save_revisions` row lock (ADR 0006) already serialises writes to one
  save. This extends that to the account, for growing writes only.

Rejected: `SERIALIZABLE` transactions, which need retry plumbing on every
write; and a trigger counting saves, which covers the count but not the bytes.

### 6. Body limits per route group, plain JSON

| Route group (ADR 0020) | Limit | Why |
|---|---|---|
| API | **12 MiB** | The largest legitimate body is `createSave` of a whole save, up to ~10 MiB. JSON import also creates a save this way. The headroom covers the client's measure running a few percent over the server's, plus the envelope. |
| identity events | **64 KiB** | One signed Kinde JWT about one user, a few KB. This stops anyone pushing megabytes at an unauthenticated route. |
| probe, wake | none | They read no body. |

- **Over either limit is `413`**, in ADR 0009's envelope, through Hono's
  `bodyLimit()` (ADR 0020).
- **One API figure, not a smaller one for batches.** An import is one ordinary
  batch (ADR 0008), and a large import into a large save can legitimately run
  to hundreds of KiB. The cap already bounds what a batch can add.
- **`createSave` stays one atomic request.** A chunked upload was considered
  and rejected. A half-uploaded save would exist between requests, which breaks
  ADR 0010's single-`201` upload and its `409`-means-adopt rule. It would need
  an upload session, a staging area, per-chunk keys and a purge job, all for
  saves above a few MiB.
- **Plain JSON, no request compression in v1.** Compression shrinks only the
  raw body buffer, not the heap: the dominant cost is the parsed object graph,
  5–10× the JSON size whatever format it arrived in. It would also need the
  limit enforced on decompressed bytes (a zip bomb otherwise), and another
  header through CORS and the Worker. **Request compression is a roadmap
  item**: accepting `Content-Encoding: gzip` later is backwards compatible and
  needs no `WIRE_VERSION` bump.

## Amendments

- **ADR 0009.**
  - §2: `507`'s error envelope gains `reason` (section 4).
  - §6: "A body limit below Cloud Run's 32 MiB" is 12 MiB for the API group and
    64 KiB for identity events. `checkCapacity` is defined by section 3.
    "`listSaves` returns every summary; the storage cap bounds how many there
    are" is now concrete: at most 3.
  - §7: step 6 keeps only ownership (`404`). The storage cap moves into step 7:
    `lock_account()` comes first, and the measurement and the save-count check
    run beside Group B's re-validation, refusing with `507` and a rollback.
- **ADR 0016**, §2: the function table gains `lock_account()`, granted to `app`.
- **ADR 0020**, §4: `bodyLimit()`'s value is section 6's table.
- **ADR 0021**, §4: the cap's measure is the server's, as defined in section 2.
  It still measures document bytes with snapshots excluded, but `checkCapacity
  {bytes}` is now a close estimate of it rather than the identical figure.

## Consequences

- **The design note is stale on one more point:** account mode holds at most 3
  saves, not "any number".
- **The client**:
  - shows the 3-save limit in its save list;
  - refuses JSON import, which always creates a save, at 3 saves, using
    `checkCapacity`;
  - words `full` by `reason`;
  - keeps treating `413` as `full`.
- **The shared package**'s error-envelope type gains the optional `reason`.
  It ships in a package release, and the server's pin moves with it.
- **Rate limiting** inherits two facts. First, a legitimate account calls
  `createSave` at most a handful of times, so a tight per-account limit there
  costs nothing. Second, `applied_batches` grows outside the cap until its
  24-hour purge (ADR 0006), so batch frequency per account is the bound on it.
- **The deploy path** inherits a memory constraint. Parsing a 12 MiB body takes
  roughly 50–100 MiB of heap. Instance memory and Cloud Run's concurrency must
  be set so a burst of maximum-size bodies cannot exhaust an instance.
- **CI's RLS suite** (ADR 0016) gains tests:
  - `lock_account()` exists with `search_path` set and is executable only by
    `app`;
  - the measurement sees only the caller's rows;
  - a batch that crosses the cap is rolled back;
  - a shrinking batch over the cap is accepted;
  - a fourth `createSave` is refused with `save_count`.
- **Nothing was applied.**

## Amended by

- **ADR 0023 (rate limiting)**: §5's exemption is withdrawn. Every batch takes
  `lock_account()`, pure-delete batches included, because the 2 MiB
  `applied_batches` budget is checked in every batch.
