# ADR 0033 — applyBatch judges the end state before any SQL

Status: Accepted
Date: 2026-11-17
Deciders: author + implementation session
Ticket: `Server Issues/v1/issues/09-batches.md`
Builds on: ADR 0006 (conditional writes), ADR 0009 (the request path), ADR 0010
(the request hash), ADR 0032 (validation after the claim).
**Amends ADR 0006 and ADR 0009**: see *Amendments*.

## Context

Building `POST /v1/saves/{id}/batches` turned up four things the earlier ADRs
leave open or settle differently from what the code needs.

- **Where Group B runs.** ADR 0009 §7 writes the rows, then re-validates
  Group B "against the save as the batch leaves it". The client's local store
  computes that end state in memory and judges it before it stores anything.
  The conformance suite runs the same cases against both, so they must give the
  same answer to the same batch.
- **Constraint errors as outcomes.** ADR 0006 has the handler map a foreign-key
  violation to `gone`. The local store has no foreign keys. A create under a
  parent deleted elsewhere fails its Group B check (`missing_parent`) and comes
  back `422`.
- **Write order.** SQL writes table by table, so with immediate uniques an
  ordinary action breaks one halfway through. Swapping two depth ranks is one
  case. Replacing a formation position on the same slot is another.
- **Ownership and the key.** ADR 0009 §7 checks ownership at step 6, before the
  transaction. ADR 0032 puts the claim first, so that a reused key is always
  `key_reused`.

## Decision

### 1. The order of one batch

In one transaction:

1. claim the batch key: replay a stored `200`, or answer `key_reused`;
2. take the save's `save_revisions` row `FOR UPDATE`, or answer `404`;
3. Group A (`validateBatch`), or `422`;
4. the version check (`checkBatchVersions`) against the rows of **this save**,
   plus a create whose id the caller holds in another save, or `409`;
5. Group B (`validateSaveAfterBatch`) on the end state computed in memory, as
   the local store computes it, or `422`;
6. the writes, the revision bump, and the stored response.

Locking the revision row at step 2, rather than at the bump, makes batches on
one save serialise from the start. The second batch checks versions against
what the first committed, so the `UPDATE`s need no version predicate of their
own.

### 2. The end state is judged before SQL

Only a batch that passed steps 4 and 5 reaches SQL. A refusal is therefore never
a constraint error, and the server answers what the local store answers. That
includes `422 missing_parent` for a create under a parent deleted elsewhere.
The client reloads on either `409` or `422`, so the user sees the same thing.

The in-memory apply mirrors the schema's cascades. A spec holds it to the
catalogue's foreign keys, so the two cannot drift silently.

### 3. The uniques inside a save are deferrable

Migration 0007 makes the in-save uniques `DEFERRABLE INITIALLY IMMEDIATE`, and
`applyBatch` runs `SET CONSTRAINTS ALL DEFERRED`. Group B has already refused an
end state that would break one. SQL writes creates and updates parent-first,
replaces each written player's position set, then deletes child-first. A delete
is scoped to the save named in the path.

### 4. Ids held elsewhere

- **The caller's own row in another save**: `409`, `stale`, with the current
  row, from both `createSave` and `applyBatch`. That is ADR 0006's create row,
  read across all of the caller's saves.
- **Another user's row**: the opaque `422 duplicate` from ADR 0006, raised by
  the insert's primary key.
- **An update or a delete of a row in another save**: the row is not in this
  save. An update is `gone`. A delete succeeds and touches nothing.

### 5. The request hash names the save

`applyBatch` hashes `{save_id, batch}`, the body as sent (ADR 0032 §2). The same
key on two saves is two requests, so the second gets `key_reused`.

### 6. Snapshots waited for ticket 11

Until server v1 ticket 11 stored snapshots, a batch carrying `snapshot` or
`consume_snapshot` was refused with `422`, never applied without the snapshot.
Ticket 11 lifts that: step 5 also runs ADR 0021 §3's rule, and step 6 takes or
consumes the snapshot after the writes.

## Amendments

- **ADR 0006, Consequences.** "The handler maps foreign-key violations to gone"
  no longer applies. A missing parent is Group B's `missing_parent`, `422`, as
  in the local store.
- **ADR 0009, section 7.** Step 6's ownership check moves inside the
  transaction, after the claim (§1, step 2). A reused key on a missing save is
  therefore `key_reused`. A landed key replays its `200` even after its save is
  deleted.

## Consequences

- **The in-memory apply exists twice**, here and in the client's local store.
  It belongs in the shared package beside `checkBatchVersions`. Until then the
  catalogue spec pins this copy to the schema.
- **A reported version can be one low.** When one batch updates a row and
  deletes the row its pointer names, `ON DELETE SET NULL` bumps the stored row
  a second time. The local store reports the same, and the client reloads
  whenever a revision jumps.
- **Two batches on different saves of one user** can wait on each other while
  both purge expired keys. They do not deadlock, and the wait is a few rows.
