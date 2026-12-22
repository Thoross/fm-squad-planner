# ADR 0017 — JSON save export and import: one envelope on the local schema version, fresh ids, refused whole

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/24-json-save-export-import.md`
Related: ADR 0001 (validation is the shared package's), ADR 0002 (caller ids,
`version` marks persistence), ADR 0003 (`schema_version` and the migration
chain; export as the way out of a failing store), ADR 0004 (snapshots), ADR
0009 (local mode replaces the one save after a confirm); server ADR 0006
(JSON import must mint fresh UUIDs), server ADR 0008 (the export is an archive
with its own versioning), server ADR 0009 (export has no endpoint), server ADR
0016 (a reused id is refused across users), server ADR 0018 (export before
account deletion), server ADR 0022 (3 saves, 10 MiB)

## Context

The design note fixes the product behaviour: **a JSON export covers one save,
and importing one always creates a new save**, never sharing the squad import's
additive-update rules. Export has no server endpoint (server ADR 0009): both
modes serialise the save they hold in memory. ADR 0003 left open whether
importing an older file reuses its migration chain. Server ADR 0018 left open
whether "Export everything" makes one file or several.

An account save has no `schema_version` of its own — the server holds rows —
but the in-memory save is the same JSON-plain shape in both modes, and that
shape is exactly the local document ADR 0003 versions.

## Decision

### 1. One envelope, versioned by the local `schema_version`

```json
{
  "format": "fmsp-save",
  "schema_version": 1,
  "exported_at": "2026-11-13T16:00:00Z",
  "save": { "…": "the save document" }
}
```

- **`schema_version` is ADR 0003's counter**, not a second one. Both modes
  write the version of the in-memory shape the code holds.
- **An older file runs ADR 0003's forward-only migration chain**, the same pure
  functions, so the chain's frozen fixtures cover import as well.
- **A newer file is refused on the import screen**: "this file was made by a
  newer version of FM Squad Planner — reload to update". It is *not* the
  `outdated` `StorageError`: nothing stored is out of date, only the file.
- **A missing or wrong `format`** is refused as "not an FM Squad Planner save".
- **`WIRE_VERSION` is not in the file**: it versions requests, not data. The
  game version is already there as `save.game_label`.

Rejected: an export version of its own mapped onto `schema_version` — a second
chain, or a translation layer, for no gain.

### 2. What is in the file

- **The save document only.** The snapshot is left out — it is an undo buffer
  (ADR 0004; server ADR 0018), and an import creates a save with no undo.
- **Stripped on export:** every row's `version`, the `revision`, `created_at`
  and `updated_at`. Under ADR 0002, no `version` means a create, which is what
  an import is.
- **Kept:** every id and every pointer (`active_club_id`, the season pointer),
  so the file is a faithful archive. Import rewrites them (section 3).

### 3. Import mints every id fresh

- **Every id is regenerated with `crypto.randomUUID()`, and every reference is
  rewritten**, always — not only on collision. Server ADR 0006 requires it:
  re-importing into the account that wrote the file would otherwise hit the
  live save's ids, and server ADR 0016 refuses a reused id even across users.
- Catalogue references (natural keys: positions, roles, nations) are not ids
  and are untouched.
- This happens above the interface, as ADR 0002 section 6 requires.

### 4. The order, and an invalid file is refused whole

1. Parse; check `format` and `schema_version` (section 1).
2. Migrate if older.
3. Rewrite ids.
4. **Validate the whole save with the shared package's Group A and B
   validators.** On any rejection, **nothing is written**, and the import
   screen lists the rejections through the package's formatter — the one
   rejection shape, no new one. No partial import and no row-by-row review: an
   export was valid when written, so a failure means a damaged file, not data
   to triage. (The squad import's review screen exists because FM data is
   messy; this is not that.)
5. **Local mode:** only now ADR 0009 section 10's replace-confirm, so a broken
   file never asks the user to give up their save.
   **Account mode:** `checkCapacity` with the document's bytes; a refusal is
   worded by its `reason` (`save_count` at 3 saves, or `bytes`).
6. `createSave`.

> **Amended by ADR 0031 (2026-12-21):** in account mode, an imported save whose
> name is already in use takes the next free number, "Sam Okafor (2)".

> **Amended 2026-11-18 (client ticket 29):** the import is also offered above
> the setup form (`/new`, ADR 0009 §7), not only in `/settings`. A browser with no save lands on setup, and `/settings` needs a loaded save.
> That browser may be a fresh one, or one where a replace deleted the old save
> but could not store the new one. Without the import on setup, neither could
> take in an exported file without first making a throwaway save. Steps 1–4
> and 6 are unchanged. Step 5's replace-confirm runs only when a save is held.
> With none, the import goes straight to `createSave`. After setup's own
> *Start a new save instead* confirm, it does not ask a second time.

### 5. "Export everything" makes one file per save

- Before account deletion (server ADR 0018), the client loop writes **one file
  per save, each in section 1's envelope**, so every exported file goes back
  through the one import path. Downloads are spaced slightly apart, and the
  dialog warns that the browser may ask to allow multiple downloads.
- **File name:** `<manager_name> — <game_label> — <YYYY-MM-DD>.fmsp.json`, with
  characters unsafe in file names removed. *Amended by ADR 0031 (2026-12-21):*
  `<save name>` replaces `<manager_name>`.

Rejected: one bundle holding several saves — a second format and a picker,
which in local mode leads straight to "this replaces your one save". A zip —
a dependency and an archive reader in the import path to save at most two
downloads.

## Consequences

- Settles ADR 0003's open consequence: import **does** reuse the migration
  chain.
- A `schema_version` bump now has two readers — the local store and old
  export files on disk, which can be arbitrarily old. Migrations are never
  deleted.
- Export and import are plain `.ts` (serialise, parse, migrate, rewrite ids)
  and never import Svelte; the screen that drives them sits in `/settings`
  (ADR 0009). *Amended 2026-11-18: import is also on setup; see §4.*
- **The design note is amended** in the same session: the *Account lifecycle*
  export paragraph and the "JSON export covers one save" designer's call,
  which also had ADR 0009's local-mode replace stale.
