# ADR 0014 — The import pipeline is a pure module over a derived proposal, committed as one waited-on batch

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/20-import-pipeline-module.md`
Related: ADR 0001 (validation is the shared package's), ADR 0002 (storage
interface), ADR 0007 (depth-slot assignment and its rank rules), ADR 0009 (one
`activeSave`; imports target the active club), ADR 0012 (only `ratings/`
compares ability); server ADR 0006 (conditional writes and batch
idempotency), server ADR 0008 (the canonical import format, its matching and
its merge), server ADR 0022 (cap and body limits), server ADR 0023 (rate
limiting)

## Context

Server ADR 0008 fixed the format, the matching rules and the merge, and gave
the whole pipeline to the client:

```
source file → adapter → canonical rows → validation → review screen → merge
```

Commit is one ordinary batch, and there is no import endpoint. The shared
package `0.3.0` ships the decoders (`fromCsv`, `fromJson`), the row validator
(`validateCanonicalRows`) and the matching key (`normaliseName`). On a
validated row, an optional field that isn't supplied is absent, never `null`.

This ADR decides the module that runs the pipeline: the adapter interface,
where the module lives and what holds state, the shape of the proposal, what
the batch contains, how commit behaves, and what ratings the import uses. It
also adds one thing ADR 0008 left out, which is placing the starting eleven on
the depth chart.

## Decision

### 1. An adapter takes a `File` and returns unvalidated rows

```ts
interface ImportAdapter {
  id: 'canonical-csv' | 'canonical-json'   // later: 'fm-rtf', 'fm-xlsx'
  extensions: readonly string[]
  decode(file: File): Promise<DecodeResult> // the package's type
}
```

- **It takes a `File`, not text**, because XLSX is binary. The two canonical
  adapters call `file.text()` and then `fromCsv` or `fromJson`.
- **It returns raw rows or file-level `ImportFileError`s. It never
  validates.** `validateCanonicalRows` runs once, after whichever adapter ran.
  That's what makes a later RTF or XLSX adapter a new adapter and never a
  second path: an adapter only converts.
- **The file's extension picks the adapter**, from a plain list. An unknown
  extension is a file-level error that names the accepted types. Nothing sniffs
  the file's content.

Rejected: adapters returning validated rows, since every adapter would then have
to remember to validate.

### 2. A pure module; the review screen holds the only state

> **Amended 2026-12-27, planning sc-53:** the shell also knows that a review is
> open, and nothing else about it. ADR 0025 §7's modal says the review will be
> lost, and a sign-out it stopped carries on after **Discard**.

`src/lib/import/` sits beside `src/lib/depth-risk/`. It has no Svelte and no
storage access:

- `decodeFile(file, adapters)`, which decodes and validates;
- `propose(rows, clubSlice, decisions) → Proposal`;
- `nearMatch(key, candidates)`, the possible-match hint (§5);
- `buildBatch(proposal, clubSlice) → Batch`.

`clubSlice` is the active club's players with their positions, and its
formations with their positions and depth slots. A pure selector builds it from
the save, as `formationSlice` does for depth risk.

The import screen holds exactly two things in `$state`. One is **the parsed
file**: the accepted and rejected rows, fixed once the file is read. The other
is **the user's decisions**, keyed by row index. **The proposal is a
`$derived`** of those two plus `activeSave.current`.

This makes server ADR 0008 §10 free. A conflict reloads the save, which
reassigns `current`. The proposal then recomputes against the reloaded save,
and the decisions survive because they never lived in it.

The review lasts only while you're on the import screen. Leaving `/import` with
an uncommitted review asks you to confirm discarding it. It isn't persisted.
Canonical files are transient (server ADR 0008 §5), so a lost review means
picking the file again.

Rejected: an import store on the `activeSave` singleton, which would make that
object bigger for a flow that lives on one screen. Also rejected: persisting the
review in IndexedDB, which adds a schema for a few minutes of work.

### 3. One decision per row; everything else is recomputed

```ts
type RowDecision = {
  included: boolean                                // the tick; default true
  target: 'auto' | 'new' | { player_id: string }   // 'auto' = ADR 0008 §6
  edits: Partial<Record<CanonicalField, unknown>>  // overrides on the raw row
}

type ProposedRow = { index; raw; row: CanonicalRow | null; included } & (
  | { group: 'update'; player_id; diff: FieldChange[]; via: 'match' | 'chosen' }
  | { group: 'add'; possible_match: string | null }
  | { group: 'ambiguous'; candidates: string[];
      reason: 'several' | 'collision' | 'target_gone' }
  | { group: 'rejected'; rejections: Rejection[] })
```

- **An edit is an override on the raw row.** The effective row is the
  validation of `{...raw, ...edits}`, re-run every time. Fixing a rejected row
  and correcting an accepted row's CA are the same operation. A row that passes
  rejoins matching, and a row that fails moves to "won't be imported".
- **A chosen target is a player id.** If that player is gone after a reload,
  the row becomes `ambiguous` with `target_gone`.
- **The one-target rule (ADR 0008 §6.5) covers overrides too.** If two rows
  land on one player, by matching or by choice, both become `ambiguous` with
  `collision`.
- **Ambiguous rows block commit, and unticking one unblocks it.** Excluding a
  row is a decision, not a guess. A row can be unticked in any group.
- **`diff` holds only the changed fields**, each as `{field, from, to}`.
  Positions compare as a set, so a change of order alone is not a change.

### 4. A matched row with nothing to change stays an update

Re-imports often match players whose supplied fields equal what's stored. Such
a row stays in the update group with `diff: []`, which keeps ADR 0008's four
groups. The screen shows these rows collapsed ("12 players unchanged"). **They
are left out of the batch**, since an empty update would bump `version` and
could raise a false `conflict`. An edit that gives one a diff moves it back
among the updates. The post-import notice counts them.

Rejected: a fifth "unchanged" group, which changes the server ADR's vocabulary
for what is only a way of displaying rows.

### 5. The possible-match hint

ADR 0008 §6.6 shows near-misses as a hint on a proposed add, never applied.
`nearMatch` works on `normaliseName` keys with punctuation also stripped, and
hints when any of these holds:

1. **Edit distance**: Damerau–Levenshtein ≤ 1 for keys up to 5 characters, and
   ≤ 2 for longer ones (`Jon Smith` / `John Smith`).
2. **Token containment**: every token of the shorter name appears in the
   longer one, whole or as a prefix of 2 or more letters (`Vinícius Jr.` /
   `Vinícius Júnior`, `Son` / `Son Heung-min`).
3. **Initial plus surname**: the last tokens are equal, and one name's first
   token is a single letter matching the other's initial (`J. Smith` /
   `John Smith`).

- **The candidates are the club's players not already targeted** by another
  row.
- **At most one hint per row.** The lowest edit distance wins, and ties go by
  name order. Clicking the hint sets `target: {player_id}`.
- The thresholds are named constants. They're unit-tested against a fixture of
  real FM name pairs that includes pairs which must not hint. `Silva` /
  `Silvan` does hint under rule 1, and is accepted because a hint is only a
  suggestion.

### 6. What the batch contains

For every row that is included and not rejected, once no included row is
ambiguous:

- **Add**: a player `create` with an id from `crypto.randomUUID()`, minted when
  the batch is built, and `club_id` set to the active club. It carries the
  row's supplied fields, and missing fields take the entity defaults through
  `validateBatch`'s parse, not a second table of defaults. **Positions ride on
  the player's write.**
- **Update**: a player `update` carrying its base `version` and only the
  `diff` fields. Positions go in only if the set changed. `availability`,
  `availability_note` and `notes` are never in a row, so a re-import can't
  reach them.
- **No transfer-plan writes.** A buy-list target who now appears in the squad
  isn't marked as signed. That stays with Sign a player.
- **No capacity preflight and no splitting.** A 150-row import is about 60 KiB,
  far under the 12 MiB body limit (server ADR 0022), and no ADR caps the rows
  in a batch. `checkCapacity` is rate-limited and only estimates. The batch is
  atomic, so a `507` refuses it harmlessly and is handled as `full`.
- **The starting eleven's depth placement** (§7) joins the same batch.

### 7. The starting eleven is placed; nothing else is assumed

The import places **only the players FM has picked for the starting eleven**.
Every other player lands in the squad unplaced, and putting them on a depth
chart is the user's job (ADR 0007).

**The source is a new import-only column, `selected_slot`, editable on the
review screen.** It holds the slot code a player is picked at in FM's current
lineup, and is empty for everyone else.

- **It is not a player field.** It's never stored on the player and goes
  nowhere except placement. Server ADR 0008 §3 is amended to say a row is the
  player's own fields **plus `selected_slot`**. The schema is still derived
  with `.extend()`, never written beside it.
- **Its value must be a known slot code** (`slot_unknown`), but it **doesn't
  have to be in the row's `positions`**, because FM lets you start a player out
  of position. The review notes an out-of-position pick but doesn't reject it.
- It's optional. A file without it imports as before, and the review screen
  lets the user mark or correct the eleven by hand. `WIRE_VERSION` doesn't
  move, because the column never crosses the wire.

**The formation is inferred from the eleven slot codes**, which a formation's
positions already are (`formation_positions.slot_code`):

1. Inference needs **exactly 11 distinct slot codes, one of them `GK`**,
   counting included, non-rejected rows only. Anything else, such as 10 marked,
   two players on one slot or no keeper, shows a review warning ("Starting XI
   incomplete: no formation placed"). **That doesn't block commit**: the players
   still import, just unplaced.
2. **If the active club already has a formation with exactly that set of slot
   codes**, the eleven go into it. The active formation is checked first, then
   the others in `sort_order`.
3. **Otherwise the review proposes a new formation**:
   - Its positions are those eleven, each with the default `depth` and null
     roles. FM's `best_role` is the player's best role, not the role picked in
     the tactic.
   - Its name is derived from the outfield bands, for example `4-2-3-1`, and
     can be edited on the review screen.
   - It **becomes the active formation only if the club has none**. Otherwise a
     checkbox, off by default, offers "Make this the active formation".

> **Amended by ADR 0019 (2026-11-13):** when the eleven's slot set exactly
> matches a formation preset, the proposed name is the preset's
> (`3-5-2 (wing-backs)`), and the band name is only the fallback. The
> positions are built by the shared helper in `src/lib/formations/`, with
> `sort_order` in the grid's reading order.

**Placement reuses the depth chart's rank rules.** Each picked player goes to
rank 1 of their slot through `placeAt(chart, formation_position_id, player_id,
rank, {onFull})`. That is one pure function, extracted from ADR 0007's
interaction code so that the chart and the import share it:

- Placing on a filled position inserts, and the occupant and everyone below
  move down one.
- A player already in that position is reordered to rank 1, never duplicated.
- A player's slots at other positions are kept.
- **On import, a full position grows instead of pushing anyone off**
  (`onFull: 'grow'`). Its `depth` goes up by one, which is a
  `formation_positions` update with its `version`. The chart keeps ADR 0007's
  fall-off (`onFull: 'fall_off'`). The difference is deliberate: an import
  only adds.
- The review lists what placement will do, in ADR 0007's announcement wording
  ("Saliba → DCR #1; Gabriel and below move down one").
- A player's placement follows their row's tick. There is no separate control.

In the batch, this produces depth-slot creates for the new placements,
depth-slot updates (with `version`) for shifted ranks, and the `depth` updates.
A new formation adds its `formation` and `formation_positions` creates.

**This is import only.** Creating a formation by hand doesn't infer anything,
and the user fills its depth chart. That path belongs to the formation
templates ticket.

### 8. Commit waits on one batch and is never optimistic

Ordinary edits are optimistic (ADR 0002 §4). An import commit isn't, because a
conflict has to return the user to the review rather than report "change not
saved".

- **Commit drains the save's queue first**, as switching saves does (ADR 0009
  §9). It then dispatches the import batch through the same queue and
  **waits**. The review is locked while it waits, and Commit can't be pressed
  twice.
- **`applied`**: apply the result, go to `/squad`, and show the notice: "8
  updated, 3 added, 12 unchanged, 1 not imported: <names>; Starting XI placed
  in 4-2-3-1".
- **`conflict`**: reload, stay on the review, recompute (§2), and show a banner
  naming what changed elsewhere, taken from the `stale` and `gone` rows. The
  user commits again. Nothing resubmits automatically.
- **`invalid`**: shouldn't happen, because every row was validated by the same
  validators. If it does, stay on the review, show the rejections on their
  rows, and log it as a bug.
- **`unavailable`**: Retry resends **the same `Batch` object**, with the same
  `batch_id` (server ADR 0006).
- **`full`** and **`rate_limited`**: explained by `reason`, and
  `rate_limited` honours `Retry-After`.
- **`unauthenticated`**: sign in, then retry the same batch. *Amended
  2026-12-27, planning sc-53:* signing in is a full-page redirect and the review
  isn't stored, so there is no batch left to retry. The user adds the import
  again, and ADR 0025 §7's modal says so before they leave.

The review survives every failure except `unauthenticated`, and nothing commits
without a click.

### 9. Ratings: display only, never matching

- Matching uses no ratings. The tie-breaks are nationality, then age.
- **The diff treats current ability as one field, stars and scale together.**
  `2★ youth → 2★ first-team` is a change. The equality check is
  `sameCurrentAbility(a, b)` in `src/lib/ratings/`, so ADR 0012's "only
  `ratings/` compares ability" holds.
- A scale flip is flagged on the diff as not comparable with the old value,
  but it isn't blocked, since a promotion from youth is normal.
- Potential is a plain numeric range, outside ADR 0012, and is diffed
  directly.

## Consequences

- `src/lib/import/` is unit-tested in Vitest node mode against plain fixtures,
  the near-match fixture included. It needs no browser and no storage.
- **`placeAt` is extracted from the depth chart into a pure function** with
  `onFull: 'fall_off' | 'grow'`. ADR 0007's rules are unchanged, and only
  their home moves.
- **`sameCurrentAbility` joins `src/lib/ratings/`.**
- **The shared package must ship `selected_slot`** (release `0.4.0`) with an
  amendment to server ADR 0008 §3 and the regenerated format document. That
  blocks the AI prompt's wording. The module doesn't wait on it, because
  manual marking works without the column.
- The import review screen inherits the Starting XI marking, the
  inferred-formation name and activation controls, the placement list, the
  possible-match hint, the unchanged fold and the locked waiting state. Their
  layout is that ticket's.
- A formation can now come into existence by inference as well as by hand. The
  formation templates ticket must keep the two consistent, naming included.
