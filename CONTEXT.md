# Context — fm-squad-planner-server

The API and database half of FM Squad Planner, a squad-depth planning companion
for Football Manager. The client is a separate repo and a separate deployment:
`fm-squad-planner-client`.

Product behaviour is decided in the vault note `FM Squad Planner — Design`.
Server decisions are tracked in `Server Issues/server-half/map.md` in the same
vault (see `docs/agents/issue-tracker.md`), and architectural decisions land in
`docs/adr/`.

## Glossary

Terms are listed as the domain uses them. Where a plausible synonym is
deliberately avoided, it is named so the vocabulary does not drift.

### Save

A manager profile. The root of everything a user owns. An account user may hold
any number of saves; a local (anonymous) user has exactly one. **One save is
active at a time per user.**

A save carries a manager name, a **save type** and a **game label**. It is not
a snapshot, a file or a slot — avoid "profile" for it, which reads as an account
setting.

### Save type

`single_club` or `journeyman`. Chosen at setup; it controls whether club
switching is shown at all, not what the data may contain.

### Game label

`FM26` or `FM27`. A label only — the role catalogue is identical in both, so
nothing branches on it.

### Club

A club managed within a save, with **tenure dates** rather than a run of
seasons. Several per save. Leaving a club does not delete it: its squad,
formations and transfer plans stay readable, and the journeyman club list is
ordered by tenure dates.

### Tenure

A club's `tenure_start` and optional `tenure_end`. An open `tenure_end` means
the manager is still in post. Tenure is **not** derived from seasons and is not
constrained to align with them — a tenure may begin mid-season.

### Season

A **label plus a real date range**, never a derived one. The label is free text
(`2026/27`, `2027`) because season naming differs by country, and the start and
end dates are set by the user because season calendars do too.

A season belongs to a club. Consequences the schema must honour:

- **A season is not a club boundary.** The same label may appear under two
  clubs, and **seasons at different clubs may overlap**. Nothing compares
  seasons across clubs by label.
- Seasons within one club may **not** overlap — enforced by an exclusion
  constraint.
- **Contract expiry is judged by comparing dates** against the season's actual
  range, never against a year boundary.

### Active club / active season / active formation

The save records which club is active; the club records which season and which
formation are active. All three are **stored pointers**, set explicitly rather
than derived — by Taking over a new club, by Advance Season, and by the user
switching formation tab. Composite foreign keys keep each pointer inside its own
parent.

### Registration limits

The per-season squad-composition rules: squad maximum, foreign player limit,
minimum homegrown in nation and at club, and loan caps, each with an
include/exclude **toggle** for U21, U18, loaned-out, youth-contract and
amateur-contract players. **Scoped to the season, not the club** — promotion or
relegation changes them without the manager moving, and past seasons keep the
rules they were played under.

### Wage budget

Set **per season**, not once per club. Stored in the period FM reports it in
(`per_week` or `per_annum`) with the period recorded, so a displayed figure is
never ambiguous. Past seasons' budgets stay readable.

### Snapshot

An **undo buffer, not history.** One per save — the most recent Advance Season,
replaced each time. Server-side it is a single JSONB blob row rather than
duplicated rows across every table. Snapshots are not synced between devices and
not migrated on sign-up.

### Player

First-class and club-scoped. A player exists independently of any formation —
this is the point of the rebuild. **Removal and deletion are different acts:**
taking a player out of a depth slot leaves them in the squad as *unassigned*;
deleting them is separate and deliberate, and the confirmation names the slots
they occupied. No foreign key reaches a player from the formation side, so no
formation edit can destroy one.

### Current ability

A value **plus the scale it was measured against** — `stars` 0–5 in half steps,
`scale` `first_team` or `youth`. Never one without the other: a youth-scaled
3.5★ and a first-team 3.5★ describe very different players. Rendered gold for
first-team, grey for youth, matching FM. Both fields are required.

Comparison rules the storage shape exists to make expressible: squad averages
cover first-team-scaled players only (youth-scaled are reported as a separate
count), sorting groups by scale rather than interleaving, and the depth-risk
drop-off rule **never fires across a scale boundary**.

### Potential ability

A **range** — `floor` and `ceiling`, 0–5 in half steps, `ceiling >= floor`.
Always on the first-team scale, which is why it carries no scale of its own.
Both fields are required.

### Positions

A **set** of slot codes per player, with sides — FM's `D (RC), WB (R)` expands
to `{DCR, DCL, WBR}`. Expanded once at import, never re-parsed. A player covers
several positions and **counts once toward squad size**.

### Formation

A named depth chart, club-scoped, shown as a tab. A club records which formation
is **active**; depth-risk analysis is evaluated against it.

### Formation position

One slot code within a formation, carrying its **configured depth** (how many
ranked slots to draw) and its in-possession and out-of-possession roles. Roles
are constrained to those valid for the position's group.

### Depth slot

A **(formation position, rank)** coordinate — rank 1 is first choice. A slot
exists in the data only when filled. A player may occupy slots at several
positions within one formation but **never twice within one position**, and one
player holds a given rank.

### Transfer plan

**One per season.** Holds a **sell list** of existing players and a **buy list**
of targets.

### Target

A buy-list entry: a free-text name with a role, a priority and notes. When the
target is signed it is **marked signed and kept**, linked to the player record
it produced, so the plan still reads as a record of what was intended and what
happened. A signed target stays signed even if that player is later deleted, and
the same target cannot be signed twice.

### Catalogue

The game's fixed reference data, seeded into the database and shared by every
user: 24 **slot codes** mapped to 10 **position groups**, 50 in-possession roles
and 37 out-of-possession roles. Identical in FM26 and FM27, which is why the
game label is only a label. Never user data — these tables carry natural keys
rather than client-generated UUIDs, and no owner.

### Display currency

A **presentational** choice on the save, defaulting to `GBP`. No amount is
converted and no arithmetic depends on it; it labels figures FM reported.


## Cross-cutting rules

These bind every table, not just the spine.

- **Client-generated UUIDs.** Every record's primary key is created wherever the
  record is created and preserved by the server, so uploading a save is an
  upsert rather than an insert. Primary keys therefore carry no database
  default.
- **Last write wins, per entity, on the server's clock.** Every row carries an
  `updated_at` that the server sets; client clocks are never trusted for
  ordering. Per entity, not per save — a stale device must only lose the records
  it actually touched.
- **`user_id` on every table**, pinned to its parent's owner by a composite
  foreign key, so row-level security is a single-column predicate with no join.
- **One storage interface, two implementations.** The client talks to one
  contract backed by browser-local storage or by this API, so the server shape
  must be one a local store can mirror closely.
- **Reference data is the exception to the UUID and `user_id` rules.** The catalogue
  tables carry natural keys instead of client-generated UUIDs, and no `user_id`
  — they are read-only data shared by every user, so they need a different
  row-level-security shape from every other table.
- **Set-membership tables carry no UUID and no `updated_at`.** A row in
  `player_positions` is present or absent; there is no state for last-write-wins
  to arbitrate, so a player's position set is replaced wholesale with the player.
