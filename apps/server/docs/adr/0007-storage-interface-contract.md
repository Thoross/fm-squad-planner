# ADR 0007 — The storage interface contract and what the API must provide

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/05-storage-interface-contract.md`
Builds on: ADR 0006 (conditional writes, row versions and batch idempotency)
Counterpart: `fm-squad-planner-client` → `docs/adr/0002-storage-interface-contract.md`,
which is the full record. This ADR holds what binds this repo.

## Context

The design note's central structural decision is one storage interface with two
implementations: local, against browser storage, and remote, against this API.
A feature written against it must work in either mode without knowing which.
The interface and the API contract depend on each other with no natural
direction, so they were designed together in one client ticket, with both maps
open. That ticket superseded this map's ticket 14, a post-hoc fit check.

ADR 0006 had already fixed the write mechanism. This ADR fixes the interface it
sits behind, and from that, the endpoints this API owes.

## Decision

### The interface, in brief

```ts
interface SaveStore {
  listSaves(): Promise<SaveSummary[]>
  loadSave(saveId): Promise<LoadedSave>                // whole graph + revision
  createSave(doc, batchId): Promise<BatchResult>       // new save and upload
  deleteSave(saveId): Promise<void>
  setActiveSave(saveId): Promise<void>                 // cross-save; outside batches
  isCurrent(saveId, revision): Promise<boolean>
  applyBatch(saveId, batch: Batch): Promise<BatchResult>
  getSnapshot(saveId): Promise<SnapshotSummary | null>
  restoreSnapshot(saveId, revision): Promise<BatchResult>
}
```

- **Whole-save read; one atomic per-entity batch per user action.** Logic such
  as Advance Season, depth risk and the wage bill lives above the interface, in
  client code over the in-memory save. **The API holds no domain commands**: no
  `advance-season` endpoint, only batches.
- **The local implementation behaves like this API.** It keeps `version` and
  `revision`, refuses `stale` and `gone` writes, applies batches atomically and
  re-validates with the shared package. ADR 0006's semantics are therefore the
  contract's semantics in both modes, not a remote-only detail. The version
  check is one pure function in the shared package.
- **Outcomes are values** (`applied`, `conflict`, `invalid`). **Failures are
  typed errors** with a mode-neutral `kind` (`unavailable`, `full`,
  `unauthenticated`). On `conflict` the client always reloads the whole save.
- **Writes are optimistic, with one batch in flight per save.** The client
  mints the batch UUID and resends the same batch on retry. The remote
  implementation retries transient failures a bounded number of times with the
  same key.
- **Caller-generated UUIDs and JSON-plain values.** Dates are ISO strings.
- **`snake_case` everywhere**, matching the DDL. Every entity carries an
  **optional `version`**: absent means create, present is the base version for
  an update or delete. That is ADR 0006's table read straight off the entity.
  `revision` sits on `LoadedSave`, not on entities.
- **Snapshots are taken atomically with the batch they protect**, as a flag on
  the batch. Restoring is a write conditional on the caller's `revision`, and
  it consumes the snapshot. Snapshots are never uploaded and never returned by
  `loadSave`.
- **The upload** is the one client module that knows both modes:
  `checkCapacity` preflight, then `createSave`, and only on `applied` is the
  local copy deleted.

### What this API must provide

One endpoint per operation, and nothing chattier. Paths, status codes, the
envelope and versioning stay with ticket 12.

| Interface operation | The API provides |
|---|---|
| `listSaves` | a list of save summaries for the session's user |
| `loadSave` | **one save as one nested document**, plus its `revision` from `save_revisions` |
| `createSave` | create a whole save from one document, under a batch key (ADR 0006 idempotency) |
| `deleteSave` | delete a save |
| `setActiveSave` | switch the active save; the cross-save write ADR 0006 left to ticket 12 |
| `isCurrent` | a cheap revision check, for example an ETag or `HEAD` |
| `applyBatch` | apply one ADR 0006 batch, with an optional snapshot request committed in the same transaction |
| `getSnapshot` | snapshot metadata, or none |
| `restoreSnapshot` | restore conditional on `revision`; bumps versions and revision; consumes the snapshot |
| `checkCapacity` | the per-user storage-cap preflight (client ADR 0001 / ticket 13) |

- **Responses must distinguish** `conflict` (with ADR 0006's `stale`/`gone`
  rows), `invalid` (the shared package's per-row rejection shape), `full`,
  `unauthenticated` and transient failure. The remote implementation maps
  exactly these, and nothing else reaches the application.
- **The wire types live in the shared package**: `LoadedSave`, `Batch`,
  `BatchResult`, the conflict shape and the error kinds. The API and the client
  compile against one definition, and the exact-version pins catch drift
  between the two deployments at build time.
- **`createSave` rejects ids the session's user does not own** with no detail
  about the existing row, per ADR 0006.

Session and auth-lifecycle endpoints (tickets 06 and 27) and export are outside
this contract.

## Consequences

- **Ticket 12 is unblocked** and enumerates endpoints against the table above.
  Its granularity question is answered here.
- **Ticket 13** inherits the upload order: preflight, create under one batch
  key, and only then may the client clear its local copy. The client never
  discards local data before `applied`.
- **The snapshot is a batch option, not a separate write.** The handler takes
  the snapshot blob in the same transaction as the batch, so a failed Advance
  Season cannot have replaced the previous undo.
- **A shared-package release** adds `version` to the entity stamps, the wire
  types and the version-check function. This repo pins it at an exact version
  when its `package.json` exists.
