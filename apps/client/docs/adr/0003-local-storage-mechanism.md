# ADR 0003 — The local storage mechanism and schema migration

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/06-local-storage-mechanism.md`
Builds on: ADR 0002 (the storage interface contract)
Amends: ADR 0002 section 3 — adds the `StorageError` kind `outdated`

## Context

Local mode holds exactly one save, in the browser, with no account and no
network, and that save is the user's **only copy**. ADR 0002 already made the
local implementation (`storage/local.ts`) behave like the server: it keeps a
per-row `version` and a save `revision`, refuses `stale` and `gone` writes,
applies each batch atomically, re-validates Groups A and B against the save as
the batch would leave it, and commits a snapshot in the same commit as the batch
it protects. Values are JSON-plain and `snake_case`.

This ADR decides what sits underneath that: the browser mechanism, the on-disk
layout, how data written by an older version is migrated, and what happens when
storage is blocked, full, or newer than the code reading it.

## Decision

### 1. IndexedDB only

The local implementation uses **IndexedDB, and nothing else** — no
`localStorage` tier, no mix. Access goes through a thin promise wrapper (`idb`
or a hand-written equivalent), not an ORM-style layer such as Dexie.

Why: a batch plus its snapshot must commit as one unit, and IndexedDB has real
multi-store transactions. `localStorage` could only be atomic by storing the
whole save under one key; it is synchronous, so every write would block the main
thread while the whole save is re-serialised; and only IndexedDB-era storage can
be marked persistent. Size did not decide it: one save is tens to a few hundred
KB of JSON, which either mechanism holds.

Rejected: `localStorage` as one blob (synchronous, no persistence, no second
store for the snapshot in the same atomic write); a mix (two stores to keep
consistent with each other).

### 2. One document per save

Database **`fmsp-local`**, with four object stores:

| Store | Key | Holds |
|---|---|---|
| `saves` | save id | the whole `LoadedSave` graph, every row's `version`, the `revision`, and `schema_version` |
| `snapshots` | save id | at most one snapshot (ticket 07 defines its contents) |
| `backups` | save id | at most one pre-migration copy (section 3) |
| `meta` | key | local bookkeeping, such as the active save id |

**A batch is one `readwrite` transaction** over `saves` (and `snapshots` when
the batch carries the snapshot flag): read the document, run the shared
version check, re-validate, write the document back, commit. IndexedDB never
runs overlapping `readwrite` transactions on the same store, so two tabs'
batches are serialised by the browser and cannot interleave between the check
and the write.

The **IndexedDB database version** changes only when this store layout changes,
which should be almost never. Changes to the *data's* shape go through
`schema_version` (section 3), never through `onupgradeneeded`.

Why: every read is whole-save (`loadSave` returns the graph), so per-entity
storage would only pay off on writes, and a whole-document rewrite at this size
is cheap. The decisive reason is migration: over one document it is a pure
function from JSON to JSON, testable in isolation, rather than imperative
row-rewriting inside an IndexedDB upgrade transaction.

Rejected: per-entity object stores mirroring the server tables.

### 3. Schema migration: forward-only, validated, backed up

- The document carries an integer **`schema_version`**, starting at **1** at
  first release and independent of the shared package's semver. It is bumped
  only when the stored shape changes.
- Migrations are **forward-only pure functions**, `migrate_n(doc_n) → doc_n+1`,
  in `storage/local/`, chained from the stored version to the current one. There
  are no down-migrations.
- They run **lazily, inside `loadSave`**, never at boot. A browser with no local
  save — the common case for a returning account user — runs no migration code.
- **The migrated document must pass the shared package's Group A and B
  validators** before anything is written. If it fails, nothing is written, the
  original is left exactly as it was, and `loadSave` fails visibly.
- On success, **one transaction** writes the migrated document to `saves` and
  the untouched original to `backups`. **Only the most recent pre-migration copy
  is kept**; the next migration replaces it.
- The backup is a **silent safety net**: no UI exposes it. It exists to recover
  from a migration that validates but is semantically wrong, which validation
  cannot catch.
- Every migration step is tested against a **frozen fixture** of a real
  `doc_n`, committed to the repo, so a later change cannot silently break an
  earlier step.

### 4. A document newer than the code: `outdated`

Code **never reads or writes a document whose `schema_version` is higher than it
understands.** This happens on the first release that bumps `schema_version`: a
tab still running the old build meets a document a newer tab has migrated. A
rolled-back deploy or a stale cached build does the same.

None of ADR 0002's kinds fits — `unavailable` holds and retries, which can never
succeed, and `conflict` reloads the save with the same old code. So
**`StorageError` gains a fourth kind**:

| `kind` | Local | Remote | The application |
|---|---|---|---|
| `outdated` | stored `schema_version` is newer than the code | the API no longer supports this client version | blocks with "a newer version is open — reload to continue"; drops nothing from the queue |

The remote meaning keeps the kind mode-neutral. How the API signals it is server
ticket 12's (the API endpoint surface). The type ships with the shared package's
storage types (client ticket 16).

### 5. Storage blocked at boot: a blocking screen

If IndexedDB cannot be opened at all (site data blocked by setting or policy),
the app shows a **blocking screen** explaining that this browser is preventing
FM Squad Planner from keeping a plan, and how to fix it. There is **no
memory-only mode**: it would be a third `SaveStore` implementation that loses
everything by default.

The cases that cannot be detected — private windows whose storage is discarded
on close, and later eviction — are covered by section 7.

### 6. Quota exceeded: free the safety net, then ask

A `QuotaExceededError` aborts the transaction, so **nothing from the batch is
applied**. Then, in order:

1. If a migration backup exists, the implementation **silently deletes it and
   retries the batch once**.
2. If there was no backup or the retry also fails, it rejects with
   `StorageError` kind **`full`**. The application explains, and offers export,
   or discarding the Advance Season undo **by name** to free space.
3. **The snapshot is never dropped automatically**: it backs a promise the UI has
   made.

The failed batch is **not** retried from the queue — it would fail the same way.
The application reverts the edit to the last committed state and says it was not
saved (client ticket 11 builds that).

### 7. Persistence and the export nudge

`navigator.storage.persist()` is **not** called at save creation, because
Firefox answers it with a permission prompt. It is called **after meaningful
work**, when `navigator.storage.persisted()` is still `false`. If persistence is
refused, the app shows a gentle **"export a backup"** nudge; if it is granted,
no nudge. What counts as meaningful work is the build's call.

Neither persistence nor anything else makes a browser save durable — Safari's
seven-day cap on script-written storage applies regardless — so the JSON export
is the real backstop, and this is how it is surfaced.

### 8. Account data: none cached in v1, separable later

- **v1 caches nothing from an account.** IndexedDB holds local-mode data only;
  remote mode keeps its save in memory.
- **A future account cache gets its own database per user**, e.g.
  `fmsp-account-<user_id>`, never stores inside `fmsp-local`. Clearing it at
  sign-out is then `deleteDatabase` on that one database, which cannot touch the
  local save. Not built in v1; reserved so the offline roadmap item is not
  designed out.
- **Sign-out touches no IndexedDB in v1.** What happens to an in-flight edit at
  sign-out is client ticket 12's.

### 9. `deleteSave` removes everything the save owns

> **Amended by ADR 0010 (2026-11-10):** `meta` also holds
> `upload-declined:<user_id>` and `pending-upload`, and this transaction also
> clears `pending-upload` when it names the deleted save. The text below is the
> original.

`local.deleteSave(id)` deletes, **in one transaction**, the document, its
snapshot, its migration backup, and the active-save entry in `meta`. A leftover
backup would be an orphaned full copy of a plan the user believes has moved to
their account.

**Lint rule:** only `storage/local.ts` and `storage/local/` may touch
IndexedDB, and nothing in remote mode writes browser storage. Excepted: the auth
layer's own session storage, and per-device UI preferences such as the
`data-theme` override, which are not account data.

### 10. Cross-tab: check on return, no push

There is **no change subscription** on `SaveStore` and no `BroadcastChannel` in
v1. The application calls **`isCurrent(saveId, revision)` when the tab becomes
visible or gains focus**, in both modes, and reloads the save if it is stale and
nothing is queued. With a batch queued, it lets the batch run and converges
through `conflict`.

Two side-by-side windows can show stale data until focused or written to; that
is safe, since ADR 0002's conditional writes refuse the stale write. If the gap
ever matters, a `BroadcastChannel` hint can be added inside `local.ts` without
changing the interface.

Rejected: a `subscribe` method on `SaveStore`, which the remote implementation
has nothing to honour with.

## Consequences

- **ADR 0002 is amended**: `StorageError` has four kinds, not three. The shared
  package's storage-types release (client ticket 16) carries `outdated`.
- **Server ticket 12** must give the API a way to say "this client is too old",
  which the remote implementation maps to `outdated`.
- **Client ticket 07** stores its snapshot in the `snapshots` store, committed in
  the batch's transaction, and can rely on `full` never dropping it silently.
- **Client ticket 11** calls `isCurrent` on visibility and focus, reverts the
  edit after `full`, and shows the blocking prompt on `outdated`.
- **Client ticket 12** inherits a `deleteSave` that leaves nothing local and a
  sign-out that touches no IndexedDB.
- **The import pipeline** may meet JSON exports written at an older
  `schema_version`. Whether import reuses this migration chain is left to the
  import pipeline's client half, which is still fog.
