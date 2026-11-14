# ADR 0008 — The canonical import format, its matching and its merge

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/10-canonical-import-format.md`
Builds on: ADR 0006 (conditional writes, row versions and batch idempotency),
ADR 0007 (the storage interface contract); client ADR 0001 (the shared seam).
**Amends ADR 0002**: see *Amendments*.

## Context

The design note fixes the import pipeline and leaves its middle to the builder:

```
source file → adapter → canonical rows → validation → review screen → merge
```

The canonical format (CSV and JSON) is the only thing the review screen
understands. The first-pass adapter accepts it directly: the author hands FM
screenshots to an AI, which writes a canonical file. RTF and XLSX adapters come
later and must produce the same rows, not a second import path. The merge is
additive-update: a row matching a player updates them, anything else is added,
and nothing is deleted. The anti-goal is an import that duplicates players
already in the squad. FM draws ability as images, so CA and PA are never
trusted and review is mandatory.

Three things were already settled before this ADR:

- **A row missing CA or PA is rejected, never defaulted**, and the valid rows
  are still saved (the author's call, 2026-11-07). Import is a partial-success
  write.
- **The format's schema and its validation live in the shared package**, at
  `./import-format`, and run on whichever side is writing (client ADR 0001).
  Local mode imports with no server at all.
- **One user action is one atomic batch** (ADR 0006), and the API takes
  batches, never domain commands (ADR 0007).

## Decision

### 1. The server never sees a canonical file

The client runs the whole pipeline. Commit on the review screen produces one
`applyBatch`: creates for new players, updates with their base `version` for
matched ones, never a delete. **There is no import endpoint.**

The canonical format is therefore a **file format, not a wire contract**. The
server re-validates the batch as it does any other write, which is a backstop,
not part of the import.

Rejected: an API that accepts canonical files. Local mode would need a second
import path, which the design note forbids. Mandatory review between validation
and merge would force a stage-then-commit protocol. And import would be the
API's first domain command, which ADR 0007 rules out.

### 2. Rows carry normalised values

Every field holds the value as stored, not FM's display text: slot codes, not
`D (RC), WB (R)`; numbers, not `£1.2M`; `YYYY-MM-DD`, not `30/6/2028`;
vocabulary values, not badges. Converting is the job of the AI prompt now, and
of each adapter later. The package may ship helpers for adapters to call, such
as a position-string expander, but they belong to the adapters, not the format.

Rejected (the author's call): FM display text normalised by one parser in the
package. It would have kept every conversion rule in one place, at the cost of
parsing FM's locale-dependent formatting.

### 3. A canonical row is the player entity's own fields, plus `selected_slot`

The row schema is derived from `playerSchema` with `.pick()`/`.extend()`,
never written beside it. Same `snake_case` names and the same vocabulary
spellings, so there is no import vocabulary.

*Amended by client ADR 0014 §7*: the row also carries **`selected_slot`**, an
import-only column that is **not a player field**. It is never stored on the
player and goes nowhere except the depth placement of the starting eleven.

| Field | Required | FM column |
|---|---|---|
| `name` | yes | Player |
| `positions` | yes, at least one | Position, as slot codes: `["DCR","DCL","WBR"]` |
| `current_ability_stars`, `current_ability_scale` | yes | Ability (stars; gold `first_team`, grey `youth`) |
| `potential_floor`, `potential_ceiling` | yes | Potential |
| `best_position` | no | Best Pos, as a slot code |
| `best_role` | no | Best Role, FM's abbreviation as shown, unchecked (ADR 0002) |
| `age` | no | Age |
| `nationality` | no | Nation, as an ISO code (section 9) |
| `playing_time` | no | Playing Time, FM's label as shown |
| `contract_expiry` | no | Expires, `YYYY-MM-DD` |
| `contract_type` | no, default `full_time` | inferred from `Ama`/the youth badge and an absent wage |
| `ownership` | no, default `owned` | Inf `Loa` |
| `homegrown_status` | no, default `none` | Home-Grown Status |
| `transfer_value_low`, `transfer_value_high` | no | Transfer Value; a single figure sets both |
| `wage_amount`, `wage_period` | no | Wage |
| `hierarchy` | no, default `other` | Hierarchy |
| `selected_slot` | no; import-only, never stored | the slot the player is picked at in the current lineup |

- **Absent from the row**: `id`, `club_id`, the timestamps and `version`. The
  merge assigns them, so a canonical file can never collide on an id. That
  settles ADR 0006's "fresh UUIDs on import" for this pipeline. (JSON *export*
  and its import into a new save are a separate path, which mints fresh ids
  itself.)
- **Excluded**: the fields FM never shows, which are `availability`,
  `availability_note` and `notes`. A re-import cannot reach what the user typed
  by hand.
- **Dropped**: the badges with no field: `Lst`, `Wnt`, `Rst`, `Ctr`, `U19`.
- **Money** is the amount FM shows, as a plain number. Nothing is converted
  (`display_currency` is presentational). A value FM does not show, such as
  "Not for Sale" or `-`, is empty.
- **An import targets the active club.** Players are club-scoped, and no season
  is involved.

### 4. CSV and JSON are one format

One `canonicalRowSchema`. The forms differ only in their decoders, `fromCsv` and
`fromJson`, which each produce plain objects for that one schema.

- **JSON** is a bare array of row objects; `positions` is an array.
- **CSV** is RFC 4180, UTF-8, with a header row of the field names above:
  - column order is free, and **an unknown column is an error**, so a typo like
    `wage_ammount` cannot be silently ignored;
  - an empty cell is `null`, and a missing optional column means "not supplied";
  - `positions` is the only list, written `DCR;DCL;WBR` in one cell;
  - numbers are plain (`1200000`, `3.5`), with no separators or symbols.
- **The proof is a test in the package**: a property-based round trip (any
  valid row encodes to CSV and to JSON and decodes back equal), plus one squad
  fixture in both forms that must decode to identical rows.

### 5. No format version

Canonical files are transient. They are written from today's screenshots and
imported within minutes, and the prompt and the schema ship together. A stale
file fails loudly on an unknown column, a missing required field or a retired
vocabulary value, and is regenerated rather than migrated. An envelope
`{version, players}` would have no CSV counterpart and break section 4.

The JSON **export** is an archive, and keeps its own versioning.

### 6. Matching proposes; review confirms

Within the active club:

1. The key is the **normalised name**: case-folded, accent-folded (`José` =
   `Jose`) and whitespace-collapsed.
2. Exactly one existing player with that key → proposed **update**.
3. None → proposed **add**.
4. Several → narrow by `nationality`, then by `age` (equal, or one more, for an
   Advance Season since the last import). One left → proposed update; otherwise
   **ambiguous**.
5. One existing player can be the target of at most one row. If two rows land
   on the same player, both are ambiguous.
6. **No fuzzy auto-match.** A near-miss (`Jon Smith` against `John Smith`) is
   shown as a *possible match* hint on a proposed add, never applied. A wrong
   fuzzy update would silently overwrite another player.
7. **Every proposal can be overridden** on the review screen: retarget the row,
   or add it as new.

Age and nationality only break ties, because ages change and an AI may miss a
nation.

### 7. An import adds information and never removes it

- **Add**: missing fields take the entity's defaults, as a hand-created player
  does.
- **Update**: only **supplied, non-null** values overwrite. An empty cell or a
  missing column keeps the stored value, and **defaults never apply on update**.
  Clearing a field is an editor action.
- CA, PA and scale are required in every row, so an update always overwrites
  them.
- **Positions are replaced wholesale** by the row's set, since FM's Position
  column is the list. A hand-added slot is lost on re-import.
- The review screen shows an update as a **diff**: only changed fields, old →
  new. The batch sends only those fields, with the base `version`.

### 8. Rejected rows, ambiguous rows and commit

- Rows failing the package's validators appear on the review screen in a
  **"won't be imported"** group, each with its rejections in the package's
  per-row shape (`label`, `path`, `message`). Fixing a row in place re-runs the
  same validators, and a passing row rejoins the update/add/ambiguous groups.
- **Rejected rows never block commit.** Rows still invalid at commit are left
  out of the batch, and the post-import notice names each one. This is the
  partial success decided on 2026-11-07, and nothing is ever defaulted to make
  a row pass.
- **Ambiguous rows block commit.** They are valid but have no target, so
  committing would mean guessing.

### 9. Nationality is ISO, with the four home nations from ISO 3166-2

`nationality` holds an ISO 3166-1 alpha-2 code (`BR`, `FR`), except for FM's
four home nations, which take their ISO 3166-2 codes: `GB-ENG`, `GB-SCT`,
`GB-WLS`, `GB-NIR`. Plain alpha-2 would fold them all into `GB`. FM treats them
as separate nations, and foreign-player rules can turn on the difference.

The field is checked against the `countries` reference table instead of
`length(2)`. FM's Kosovo takes `XK`, the user-assigned code in general use.

Rejected: FM's own three-letter nation codes (`ENG`, `BRA`), which the AI could
copy as shown (the author's call, keeping ISO).

### 10. One import is one batch, and a conflict keeps the review

Commit sends **one atomic batch**, never split (ADR 0006, ADR 0007). If any
matched player changed elsewhere since load, the batch is refused as a
`conflict`:

1. The client reloads the whole save, as for any conflict.
2. The review screen keeps every **row-level decision**: edits, unticks, chosen
   targets and "add as new".
3. Matching and the diffs are **recomputed** against the reloaded save. A
   target deleted elsewhere returns its row to ambiguous.
4. The user is shown what changed and commits again. Nothing resubmits
   automatically.

Rejected: smaller batches, which break ADR 0007 and can leave a half-imported
squad.

### 11. Raw attributes: a second row kind, later

The roadmap's raw attributes (0–20, from four custom FM views) are **not** in
the squad row, and nothing is reserved for them. When they are built:

- **They are a separate attribute row kind** in the same two forms under the
  same CSV rules: a `name` plus optional attribute fields, one wide row per
  player, matched exactly as in section 6. A file is told apart by having no
  `current_ability_stars` column.
- **Attribute rows only update.** One matching no player is rejected ("not in
  the squad; import the squad first"). Section 7's "empty means keep" applies
  per attribute.
- **The expected storage is three 1:1 tables**, each keyed by `player_id` as
  both primary key and foreign key `→ players on delete cascade`, with typed
  `check (x between 0 and 20)` columns and an ADR 0006 `version`:
  - `base_attributes`: Mental and Physical, which every player has;
  - `goalkeeper_attributes`: Goalkeeping;
  - `outfield_attributes`: Technical.

  Which tables hold a row says which sets a player has, so there is no link
  table or nullable pointer. The design note's "goalkeeping attributes only for
  players whose positions include GK" becomes "a `goalkeeper_attributes` row
  only for a GK".

Rejected for storage: one JSONB object per player, which needs no migration as
the attribute list moves but cannot have the database enforce 0–20; and a link
table `(player_id, base_id, goalkeeper_id, outfield_id)`, whose cascade from
`players` stops at the link and orphans the attribute rows, because cascades run
from the referenced row to its referrers, never back.

## Amendments

- **ADR 0002.** `players.nationality` holds ISO 3166-1 alpha-2, plus the four
  ISO 3166-2 home-nation codes, referencing the `countries` table rather than
  being fixed at two characters. The table is unseeded, so nothing migrates.
  The shared package's `nationality: z.string().length(2)` becomes a lookup
  against the catalogue.

## Consequences

- **The shared package gains `./import-format`**: `canonicalRowSchema` derived
  from `playerSchema`, `fromCsv`/`fromJson`, the normaliser for matching, the
  round-trip test and a generated format document with examples, which is where
  the design note's "documented in the repo" is met. The `nationality` change
  ships in the same release, and `IMPORT_FORMAT_DECIDED` becomes `true`.
- **The API endpoint surface (ticket 12) gets no import endpoint**, and its
  per-row rejection body serves only ordinary writes. The partial success is
  client-side.
- **The client's import pipeline is now specifiable**: the review screen's four
  groups (update, add, ambiguous, won't be imported), the diff, overrides,
  commit blocked by ambiguity, and review state kept across a conflict, which
  sits beside client ticket 11's queue. The AI prompt is the client's, written
  against the generated format document.
- **The `countries` seed** must include the four home nations and Kosovo.
- **The attributes roadmap item** inherits the attribute row kind and the
  three-table storage. Whether `outfield_attributes` is written only for
  players with an outfield position is left to it.

## Amended by

- **Client ADR 0014 §7 (the import pipeline)** adds `selected_slot` to the
  canonical row (section 3). It is optional, `.extend()`ed onto the derived
  schema, and must be a known slot code (`slot_code_unknown`), but it **need
  not be one of the row's `positions`**, because FM lets a player start out of
  position. The rules across rows (exactly eleven, each slot once, one `GK`)
  are the client's review warnings, not the package's. `WIRE_VERSION` does not
  move, because the column never crosses the wire. It ships in shared package
  `0.4.0`.
