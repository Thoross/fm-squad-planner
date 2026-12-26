# ADR 0032 — Malformed requests, and validation after the batch key is claimed

Status: Accepted
Date: 2026-11-16
Deciders: author + implementation session
Ticket: `Server Issues/v1/issues/07-upload-and-open-a-save.md`
Builds on: ADR 0006 (batch idempotency), ADR 0009 (the status table and the
request path), ADR 0010 (`key_reused`, the request hash).
**Amends ADR 0009**: see *Amendments*.

## Context

Building `createSave` turned up two gaps in ADR 0009.

- **A request can be too broken to answer with a `BatchResult`.** The body
  might not be a JSON object, or might have no usable `batch_id`.
  `BatchResult` carries the `batch_id` it answers, and the shared package's
  `batchResultSchema` requires a UUID there. ADR 0009 §2's table has no row for
  this case. The same is true of `PUT /v1/active-save` with no usable `save_id`,
  which has no `BatchResult` at all.
- **§7 puts Group A before the transaction.** In that order a request with a
  reused `batch_id` and a body that fails validation gets `422 invalid`, not
  `key_reused`. Worse, a landed request that is retried after a package release
  tightens a rule is refused as `invalid` instead of replaying its stored
  `201`. That is the replay ADR 0010 exists to make safe. Ticket 07 already
  orders it the other way: "claim the key, insert, re-validate Groups A and B".

## Decision

### 1. `malformed`: a `422` with the error envelope

A request the API cannot answer in its own terms gets **`422` with the error
envelope and kind `malformed`**:

- a body that is not JSON, or not a JSON object;
- a batch request whose `batch_id` is missing or not a UUID;
- `PUT /v1/active-save` whose `save_id` is missing or not a UUID.

Once a request carries a usable `batch_id`, every refusal of its document is a
`BatchResult`: `invalid` with the package's rejections. `malformed` never
answers a document. Like `key_reused`, it is always a client bug, never a user
conflict, and the client treats it as one.

Rejected: reusing the kind `invalid`. That name is the `BatchResult` outcome,
and one name for two wire shapes would make a client switch on the body's
shape before it could switch on the kind.

### 2. Validation runs after the key is claimed

The batch transaction runs in this order:

1. claim the batch key, replaying a stored response or answering `key_reused`;
2. Groups A and B, then `422 invalid`, which rolls back the claim;
3. the writes, then the revision bump and the stored response.

Before the transaction the API reads only what §1 needs: that the body is an
object with a usable `batch_id`.

- **A reused key is always `key_reused`**, whatever the new body holds.
- **A landed request always replays its stored response**, even if a later
  package release would refuse its body.
- **The request hash covers the body as sent**: ADR 0010's canonical
  serialisation of `{batch_id, document}`, not the package's parsed value. A
  release that changes a default therefore cannot move the stored hash.
- **For `createSave`, Groups A and B run before the inserts.** The save "as the
  batch leaves it" is the document itself, so a body the package refuses is
  answered with its rejections, never with a constraint error.

### 3. Three kinds live in the API until the package has them

`not_found` (ADR 0009 §2's `404`), `key_reused` (ADR 0010) and `malformed`
(above) are not in shared `0.5.0`'s `StorageErrorKind`. The API defines them in
`src/http/envelope.ts` until a package release adds them. *Done 2026-12-23:*
shared `0.9.0` has them, with `precondition_required` and `rate_limited`, as
`ApiErrorKind`. ADR 0010's
Consequences already put the first two in the package, and `malformed` joins
them.

## Amendments

- **ADR 0009, section 2.** The status table gains a row: a malformed request →
  `422`, error envelope, kind `malformed`.
- **ADR 0009, section 7.** Step 5 keeps only the body's own shape (§1 above).
  Groups A and B move into step 7, directly after the claim in 7.1 and before
  the writes in 7.2.

## Consequences

- **The shared package** gains `not_found`, `key_reused` and `malformed`, and
  the canonical serialisation from ADR 0010. Then this repo drops its own
  copies.
- **The client's remote store** maps `malformed` and `key_reused` to a bug
  report, not to `unavailable`. That is client ticket 31.
- **`applyBatch` (ticket 09)** follows the same order.
