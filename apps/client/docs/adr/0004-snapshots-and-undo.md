# ADR 0004 — Snapshots and single-step undo

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/07-snapshots-and-undo.md`
Builds on: ADR 0002 (the storage interface contract), ADR 0003 (the local
storage mechanism)
Amends: ADR 0002 section 8 — removes `restoreSnapshot`, and makes the snapshot
a record the caller writes. Server ADR 0009 carries the matching wire change.

## Context

Advance Season is the one bulk mutation in the app with no review step, and a
local user has no server backup, so the design note requires a single-step undo
that survives a reload in both modes. What Advance Season does is narrow, and
all of it is inside **one club**:

- it adds one to `player.age` for every player at the club;
- it creates a new **season** row, carrying the label, dates, league,
  registration limits and wage budget;
- it moves `club.active_season_id` to that season.

It does not touch transfer plans, other clubs or the save. Contract-expiry
warnings are derived from dates, so nothing about them is stored.

ADR 0002 fixed that a snapshot rides on the batch it protects and that restore
is conditional on the caller's revision. It left this ticket to say what a
snapshot contains, and what a restore does after the user's **own** later
edits.

## Decision

### 1. Undo reverses only what Advance Season did

Edits made after the advance survive an undo. The undo exists for "I advanced
the wrong club" and "I advanced too early", which are often noticed only after
a few more edits; putting the club back wholesale would discard that work, and
withdrawing the undo on the next edit would remove it just when it is wanted.

Undo therefore:

1. removes the season the advance created;
2. points the club back at the season it was on before;
3. subtracts one from the age of each player the advance aged.

Rejected: restoring the club exactly as it was (silently discards later work);
offering the undo only until the next edit to the club (fragile, and it vanishes
when the user reaches for it).

### 2. The new season's dependants go with it, and the user is told first

Removing the season removes **everything that references it**, which in v1 is
its transfer plan with its sale and target rows. Edits made to the season row
itself (a corrected budget or label) go with the row, which exists only because
of the advance.

**The confirmation is built from the undo batch and names what it removes**: the
season, and its transfer plan with its entry counts. The user can cancel to keep
that work. A signed target's player survives, because the link runs from target
to player.

Rejected: blocking the undo while the season has a plan (the user decides, once
told); re-homing the plan onto the previous season (it already has one, and a
season holds one plan).

### 3. Ages count back

Each player the advance aged who **still exists and has a non-null age** has one
subtracted from their **current** age, so a correction made since the advance is
kept. The result is clamped at the package's minimum of 14. Players added after
the advance and players with no age are untouched; deleted players are skipped.

Rejected: writing back the stored pre-advance age (overwrites the correction,
contradicting section 1).

### 4. What a snapshot is

A small record **the caller writes**, sent with the Advance Season batch:

```ts
type Snapshot = {
  kind: 'advance_season';      // the only kind
  club_id: string;
  previous_season_id: string | null;
  created_season_id: string;
  aged_player_ids: string[];
  taken_at: string;            // ISO 8601
};
```

- **No ages and no copy of the club.** The record holds only what restore must
  find. It is a few hundred bytes, so the doubled footprint ADR 0003 worried
  about does not arise.
- **The label is not stored.** "Club A → 2027/28" is read from the live club and
  season rows, so a rename after the advance displays correctly.
- **The type and its validators live in the shared package**, because the
  server stores and checks it. Group A is the shape; Group B checks, against
  the save as the batch leaves it, that `club_id` and the player ids exist and
  that `created_season_id` is a season the same batch creates.
- **If `previous_season_id` has been deleted** by restore time, the club points
  at its latest remaining season by start date, or at null if none is left. The
  undo is not refused.

### 5. Restore runs above the interface, as an ordinary batch

ADR 0002 holds that the interface persists and does not compute. Restore, under
sections 1 to 3, is a computation over the current save, so it belongs where
Advance Season itself is built: above the interface, over the in-memory save.

- **Two pure functions, client-only, in `src/lib/season/`:**
  `advanceSeason(save, input) → Batch`, which attaches the `Snapshot`, and
  `undoAdvance(save, snapshot) → Batch`, which sets `consume_snapshot: true`.
  Neither imports Svelte; neither is needed by the server.
- **`Batch` gains two optional fields:** `snapshot?: Snapshot` (store it,
  replacing any existing one, in the batch's transaction) and
  `consume_snapshot?: true` (delete it in the batch's transaction). A batch may
  not carry both.
- **`restoreSnapshot` is removed.** An undo is an `applyBatch`, so it inherits
  the caller-minted batch key, the conditional writes, the `conflict` on a stale
  revision (another tab or device) and Group B re-validation without a second
  path. After a `conflict` the client reloads, and the snapshot is still there.
- **`getSnapshot(saveId)` returns the `Snapshot`**, or `null`, rather than a
  summary. `loadSave` still never returns it.
- **The confirmation is honest by construction**: the undo batch is built before
  the confirm step, and the dialog lists exactly what that batch deletes.

### 6. Lifetime

- **One snapshot per save** (the design note), replaced by every Advance Season,
  of any club. When one exists, the Advance Season confirmation says *"This
  replaces the undo for Club A → 2027/28"*, so the UI never implies stacked
  undos — including when the same club is advanced twice.
- **Made moot, it is dropped in the same batch.** A batch that deletes the
  snapshot's club or its created season also sets `consume_snapshot`, so no
  stale Undo is ever offered. Deleting an aged player does not drop it.
- **No time limit.** It lasts until replaced, consumed or made moot.
- **Always labelled with its subject**: "Undo Advance Season: Club A, 2027/28",
  shown on that club's screens, never a bare "Undo".

  > **Amended 2026-12-14 (author, shell header critique):** the label names the
  > season alone, "Undo Advance Season: 2027/28". It shows only on the
  > snapshot's club's screens, where the header's context line already names
  > the club, and the full label made the header wrap to a second or third row
  > at laptop widths. The confirmation still names the club and what the undo
  > removes, and Advance Season's replace warning still reads *"This replaces
  > the undo for Club A → 2027/28"*. Never a bare "Undo" still holds.

### 7. Modes and devices

- **No cross-device divergence.** A remote save's snapshot is the server's JSONB
  row, read through the API, and v1 caches nothing from an account (ADR 0003),
  so every device on the account sees the same undo. "Not synced between
  devices" applies only to a local save, which lives on one browser by
  definition.
- **The upload drops it** (ADR 0002 section 9), and the upload prompt says so —
  *"Your undo for Club A → 2027/28 won't carry over to your account"* — only
  when one exists. It does not block or offer to undo first.
- Locally the record is the `snapshots` store's one entry for the save
  (ADR 0003), and ADR 0003's rule that `full` never drops it silently stands.

### 8. Advance Season is the only trigger

- **JSON import** creates a new save, so it is safe by construction.
- **Account deletion** is meant to be permanent; export is its safeguard.
- **Squad import** is a bulk mutation of an existing club, but its review screen
  shows every change before commit and lets every match be overridden, and its
  values come from FM, which can be re-imported. A snapshot would also replace
  the Advance Season undo with the far more frequent import.

The design note's "the only bulk irreversible mutation" is restated as **the only
bulk mutation without a review step**, which is why it alone has an undo.

### 9. Serialising

The in-memory save is JSON-plain (ADR 0002 section 6), so `$state.snapshot` is
total over it. One test guards that property anyway: `undoAdvance`'s and
`advanceSeason`'s batches survive a `structuredClone` round trip unchanged.

## Consequences

- **The shared package** gains `Snapshot` with its Group A and B validators,
  `snapshot` and `consume_snapshot` on `Batch`, and drops `SnapshotSummary` —
  client ticket 16's release.
- **Server ADR 0009** drops `POST …/snapshot/restore`; `GET …/snapshot` returns
  the `Snapshot`; the batch handler stores or deletes the record in the batch's
  transaction. It also amends server ADR 0007 to match.
- **Client ticket 11** owns the two confirmations (the replace warning on
  Advance Season, the named removals on undo) and the labelled Undo.
- **Client ticket 12** adds the upload-prompt line.
- **The design note** is stale on "the only bulk irreversible mutation" and on
  restore's place in the interface — a ninth stale point.
