# ADR 0002 — The storage interface contract and its API conformance

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/05-storage-interface-contract.md`
Builds on: ADR 0001 (the shared seam); server ADR 0006 (conditional writes,
row versions and batch idempotency)
Binds: `fm-squad-planner-client`, `fm-squad-planner-server` (as its ADR 0007),
`fm-squad-planner-shared`

## Context

The design note calls this the central structural decision of the build:
persistence sits behind **one storage interface with two implementations**,
local (browser storage) and remote (the API), and a feature written against it
works in either mode without knowing which it is in. The interface and the API
contract depend on each other with no natural direction, so they were designed
together rather than one leading.

Three things already constrained it:

- **Mode follows the live save, not the session**, and upload is the only
  transition between modes (ADR 0001 / client ticket 02).
- **Writes are conditional per entity** against a server-set `version`, grouped
  into one atomic, idempotent batch per user action, with a save-level
  `revision` for staleness and no tombstones (server ADR 0006).
- **Runes cannot live in a plain `.ts` module**, and `$state.snapshot` can
  silently return a partial copy of an uncloneable value (client ticket 04).

There is no documented Svelte or SvelteKit precedent for a swappable storage
layer, so this contract is invented, not selected.

## Decision

### 1. The interface persists; logic lives above it

The loaded save lives in reactive state **above** the interface. Depth-risk
analysis, the wage bill and Advance Season's computation all work on that
in-memory save and never call the interface. The interface only loads and
persists.

```ts
interface SaveStore {
  listSaves(): Promise<SaveSummary[]>                  // local: 0 or 1
  loadSave(saveId): Promise<LoadedSave>                // whole graph + revision
  createSave(doc, batchId): Promise<BatchResult>       // new save and upload
  deleteSave(saveId): Promise<void>
  setActiveSave(saveId): Promise<void>                 // cross-save; outside batches
  isCurrent(saveId, revision): Promise<boolean>        // cheap staleness check
  applyBatch(saveId, batch: Batch): Promise<BatchResult>
  getSnapshot(saveId): Promise<SnapshotSummary | null>
  restoreSnapshot(saveId, revision): Promise<BatchResult>
}
```

- **Reads are whole-save.** One `loadSave` renders everything. It is one round
  trip remotely and trivial locally.
- **Writes are per-entity, one batch per user action.** That is the unit
  conditional writes arbitrate on, so a stale device loses only the rows it
  touched. A user action's rows go in one batch and are never split.
- `setActiveSave` and `isCurrent` are the only operations outside batches.
  Switching saves touches two save rows, which a one-save batch cannot express
  (ADR 0006).

Rejected: **per-entity CRUD methods** (about thirty methods, chatty remotely);
**whole-save writes** (break per-entity last-write-wins, so a stale tab
overwrites everything); **a command shape** such as `advanceSeason()` on the
interface (the logic would be duplicated in both implementations or live only
on the server, breaking local mode).

### 2. The local implementation behaves like the server

In local mode the local implementation is the authority, and it does what the
server does:

- sets `version = 1` on create and increments it on every write;
- refuses an update or delete whose base version does not match (`stale`) or
  whose row is missing (`gone`), applying the batch atomically or not at all;
- keeps a save `revision`, bumped once per committed batch, which `isCurrent`
  compares against;
- re-validates every batch with the shared package (section 5).

The version check is one pure function in the shared package, so the rule is
written once. The reason is **two tabs on one local save**: without conditional
writes locally, a tab left open since Tuesday silently overwrites today's edits
row by row, which is exactly the failure ADR 0006 exists to prevent.

This overrides the assumption, written into the ticket from the server side,
that "local mode simply never returns" a refusal. In account mode the client's
copy still never increments `version`: there the server is the authority.

### 3. Outcomes are values; failures are typed errors

The application reacts to categories, never to "IndexedDB failed" or
"HTTP 503".

> **Amended by ADR 0003 (2026-11-08):** a fourth kind, `outdated`, covers a
> client too old for the data — a stored `schema_version` newer than the code,
> or an API that no longer supports the client. See ADR 0003 section 4.

`BatchResult` carries the **expected** outcomes:

| Result | Carries |
|---|---|
| `applied` | each written row's new `version`; the save's new `revision` |
| `conflict` | the refused rows, each tagged `stale` (with the current row) or `gone` |
| `invalid` | the shared package's per-row rejection shape |

**Failures** reject the promise with a `StorageError` whose `kind` is
mode-neutral:

| `kind` | Local | Remote | The application |
|---|---|---|---|
| `unavailable` | storage blocked | network down, 5xx, cold-start timeout | keeps the change, offers a retry |
| `full` | browser quota exceeded | per-user storage cap | explains; offers export or deletion |
| `unauthenticated` | never | session expired | prompts sign-in, then retries |

- **On `conflict` the caller always reloads the whole save.** There is one
  convergence path, the same one the revision check uses. The current rows in a
  `stale` result are there to tell the user what changed, not to merge.
- A kind one implementation never produces is not a mode leak. The application
  reacts to the category. What is forbidden is asking which mode it is in.

Rejected: everything thrown (a conflict is normal under ADR 0006, not
exceptional); everything as values (every caller would handle infrastructure
failure inline).

### 4. Writes are optimistic, queued, and keyed by the caller

> **Amended by ADR 0025 (2026-11-14):** the queue stays in memory, but a queue
> that can't drain under the current session (expiry, or a sign-in redirect)
> is stashed in `meta` as `pending-writes` and replayed with the same batch
> keys when the same user returns. The text below is the original.

- **Optimistic.** The state layer applies an edit to the in-memory save at
  once, then dispatches the batch. On `conflict` or `invalid` the reload
  discards it and the user is told the change was not saved.
- **One batch in flight per save, in order.** Writes queue above the
  interface. A batch is **built at dispatch time** (base versions read, key
  minted), so it always carries the versions the previous result returned.
  Edits made while a batch is in flight join the next batch.
  `applyBatch` assumes no other batch is in flight for that save.
- **The caller mints the batch UUID** as a field of `Batch`. A dispatched batch
  is fixed, and retrying means resending the same `Batch` object, so the
  idempotency key is the same.
- **The remote implementation retries transient failures internally**, a small
  bounded number of times with back-off and the same key, before throwing
  `unavailable`. Retries after that are the user's.
- **After `unavailable`, the queue holds.** Nothing behind the pending batch
  dispatches until it applies or the user abandons it, which means reloading
  the save.

The queue and the optimistic copy are client ticket 11's to build. The contract
fixes only the in-flight rule and that the key belongs to the caller.

Rejected: pessimistic writes. They are simpler, but every account-mode edit
would wait on a network round trip, possibly a cold one.

**Async everywhere** follows: every operation returns a `Promise` in both modes,
and the optimistic queue keeps the UI from waiting on local writes too.

### 5. Validation on both sides of the interface

- **The caller validates first**, before the optimistic apply, with the shared
  package's Group A and B validators. This is the validation the user sees, and
  an invalid edit never enters the queue.
- **Both implementations re-validate** `applyBatch` and `createSave` and return
  `invalid` on failure. Remotely the API already does this (ADR 0001). Locally
  it matters more: **local mode has no DDL behind it**, so the implementation's
  re-validation is the only integrity backstop for the one copy of a local
  user's save.
- **Group B is checked against the stored save as the batch would leave it**,
  not just the batch's rows. A depth slot is valid only if its player is in the
  club, and the player may not be in the batch.
- Group C stays remote-only and reaches the application as `full`, `invalid` or
  `unauthenticated`.

### 6. What crosses the boundary: caller ids, JSON-plain values

- **The caller generates ids** with `crypto.randomUUID()` when it creates the
  record in memory. An optimistic apply needs the id before dispatch.
  Implementations never mint ids, and a create without one is `invalid`. Import
  mints fresh ids above the interface (ADR 0006).
- **Only JSON-plain values cross**: objects, arrays, strings, numbers, booleans
  and `null`. No `$state` proxies, `Map`, `Set`, `Date` or class instances.
  Dates are ISO strings.
- **The caller calls `$state.snapshot`** on what it passes in. The
  implementations are plain `.ts` modules that never import Svelte. They treat
  input as immutable and return fresh objects, which the state layer wraps in
  `$state`.
- **The in-memory save is therefore JSON-plain too.** Over JSON-plain data,
  `$state.snapshot` meets only cloneable values, so a snapshot is total by
  construction. This gives client ticket 07 a constraint rather than a
  decision.

### 7. The shared types: `snake_case`, and `version` marks persistence

- **`snake_case` everywhere**: in memory, in local storage, on the wire, in the
  DDL and in export. Confirms the shared package's 0.1.0 choice. A camelCase
  mapping would be a translation module per repo where a typo silently drops a
  field.
- **Every entity gets an optional `version`, and its presence means the row has
  been persisted.** No `version` means a create, and a `version` is the base
  for an update or delete. That is ADR 0006's create/update table read straight
  off the entity. An optimistically created record gets its `version` from the
  create's result.
- `created_at` and `updated_at` stay optional and display-only, set by
  whichever implementation is the authority.
- **`revision` is not an entity field.** It sits on `LoadedSave` beside the
  graph, as `save_revisions` sits beside `saves` on the server.

### 8. Snapshots

> **Amended by ADR 0004 (2026-11-08):** `restoreSnapshot` is removed. A
> snapshot is a small record the caller writes (`Batch.snapshot`), not
> pre-batch state the implementation captures, and an undo is an ordinary
> `applyBatch` built above the interface with `consume_snapshot: true`.
> `getSnapshot` returns the full `Snapshot`. The text below is the original.

What a snapshot contains and how it is stored are client ticket 07's to decide.
The contract:

- **A snapshot is taken atomically with the batch it protects.** A `Batch` may
  request a snapshot. The implementation captures the pre-batch state and
  applies the batch in one transaction (remote) or one commit (local). As two
  calls, a snapshot that succeeded before a failed Advance Season would already
  have replaced the previous undo. The scope captured is a field ticket 07
  defines.
- **`getSnapshot`** reports whether an undo is available and what it undoes.
  `loadSave` never returns a snapshot.
- **`restoreSnapshot(saveId, revision)`** is a write like any other. It is
  conditional on the caller's loaded revision, so a restore over another
  device's newer work is a `conflict`. It returns new versions for every
  restored row and a new revision, and it **consumes** the snapshot, which
  makes the undo single-step.
- **Snapshots never cross modes.** `createSave` carries none.

### 9. Choosing the implementation, and the upload

- **One selector**, run at boot and after each transition:
  1. a local save exists → the local store;
  2. otherwise, a session exists → the remote store;
  3. otherwise → the local store, empty.

  It is the only code that asks whether there is a session, and it asks second.
  It hands the application a `SaveStore` and nothing else.
- **The upload is one module, the only code that imports both
  implementations.** It is the sanctioned exception to "never know the mode",
  because it *is* the mode change:
  1. `remote.checkCapacity(doc)` preflight. This is **not on `SaveStore`**:
     only the server has a cap, and a local no-op on the interface would be
     dead surface.
  2. `remote.createSave(doc, batchId)`, which is idempotent on retry.
  3. **Only after `applied`**, `local.deleteSave(id)`; then re-run the selector.

  A refused or failed upload leaves the local save live and untouched. The
  local copy is never cleared before the server has durably accepted the save.
  Snapshots are dropped.

  > **Amended by ADR 0031 (2026-12-26, building client ticket 32):** the active
  > save opens both stores too, since `/saves` lists a browser save beside the
  > account's. The upload is still the only code that moves a save between them.
- **File names avoid SvelteKit 3's server-only detection**: `storage/local.ts`,
  `storage/remote.ts` and `storage/upload.svelte.ts`. Nothing named `*.server.*`
  and no `server/` directory anywhere, enforced by a lint rule. The check is disabled
  when `TEST=true`, so a wrong name would pass every test and fail at build.

### 10. What the API must provide

One endpoint per operation, and nothing chattier. Server ticket 12 owns paths,
status codes, the envelope and versioning.

| Operation | The API provides |
|---|---|
| `listSaves` | list of save summaries |
| `loadSave` | **one save as one nested document**, plus `revision` |
| `createSave` | create a save from a whole document, with a batch key |
| `deleteSave` | delete a save |
| `setActiveSave` | switch the active save |
| `isCurrent` | a cheap revision check |
| `applyBatch` | apply one batch, with an optional snapshot request |
| `getSnapshot` / `restoreSnapshot` | snapshot metadata; restore, conditional on revision |
| `checkCapacity` | the storage-cap preflight |

- **The wire types live in the shared package**: `LoadedSave`, `Batch`,
  `BatchResult`, the conflict shape and the error kinds, beside the entities.
  Both sides compile against one definition, and the exact-version pins catch
  drift between deployments at build time.
- **The API's responses distinguish** `conflict`, `invalid`, `full`,
  `unauthenticated` and transient failure. The remote implementation maps them
  to section 3's categories, and nothing else reaches the application.

Session and auth-lifecycle endpoints (server tickets 06 and 27) and export are
outside this contract.

## Consequences

- **A shared-package release is required.** It adds `version` to the entity
  stamps, the wire types and the pure version-check function. Both consumers
  bump to it at an exact version.
- **The local implementation (client ticket 06) carries more than storage**: it
  holds versions and a revision, applies batches atomically, re-validates
  against the post-batch save and commits snapshots atomically with their
  batch.
- **Client ticket 11** owns the optimistic copy, the per-save queue and the
  reload-on-conflict path.
- **Client ticket 07** inherits a total-by-construction snapshot and a contract
  in which taking a snapshot is a batch flag and restoring is a conditional
  write.
- **Client ticket 12 and server ticket 13** inherit the upload ordering:
  preflight, create, then delete the local copy, never before.
- **Server ticket 12** enumerates endpoints against section 10.
- **The depth-risk module** can now be specified as a pure function over
  `LoadedSave`, since the entity shapes are fixed.
