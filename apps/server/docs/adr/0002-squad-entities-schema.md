# ADR 0002 — Squad entities: players, ratings, formations, depth slots, transfer plans

Status: Accepted
Date: 2026-11-07
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/07-squad-entities.md`
Builds on: ADR 0001 (the save spine). **Amends it** — see *Amendments to ADR 0001*.

## Context

With the spine settled, the tables beneath a club: players, their positions and
ratings, formations with configurable depth per position, the depth slots that
reference players, and one transfer plan per season with a sell list and a buy
list.

Most of the field set is transcription from the design note. The decisions are
where the note's product rules constrain the storage shape — above all two
anti-goals, which the schema is expected to make unreachable rather than merely
unlikely:

- *A player record that can be destroyed as a side effect of a formation edit.*
- *Averaging, sorting or risk-scoring that mixes first-team-scaled and
  youth-scaled abilities as if they were the same number.*

## Decision

Eight user-data tables — `players`, `player_positions`, `formations`,
`formation_positions`, `depth_slots`, `transfer_plans`,
`transfer_plan_sales`, `transfer_plan_targets` — plus six seeded reference
tables for the game's catalogue. Full DDL in the ticket's answer.

### The database enforces structural invariants; the shared module reports

The ticket asks whether the potential-ability range invariant is the schema's
job or validation's. It is both, along a line: the database enforces what must
be **true of the data** whatever wrote it — ranges, half-steps, co-nullability,
uniqueness, referential integrity. The shared validation module (client ticket
02) owns **reporting** — messages, review-screen behaviour, cross-field
business rules.

A CHECK constraint is not validation; it is an integrity guarantee. With two
deployments, client-generated primary keys and upsert writes, dropping it means
a buggy or outdated client can persist `ceiling < floor` permanently and
nothing will ever notice.

### Ratings are required, and an ability can never exist without its scale

`current_ability_stars` and `current_ability_scale` are both **not null**, as
are `potential_floor` and `potential_ceiling` (author's call, 2026-11-07).
Stars are `numeric(2,1)` constrained to 0–5 in half steps, mirroring the design
note's `stars: 0–5 in half steps` exactly rather than storing integer
half-steps, so the client's shape and the column's shape are the same number.

Potential has **no scale column at all**. Potential is always on the first-team
scale, and omitting the column is what makes any other reading
unrepresentable.

Consequence for the import pipeline, decided by the author on 2026-11-07: a row
missing either rating is **rejected rather than defaulted**, the valid rows are
still saved, and the user is notified afterwards about each rejected player.

That makes import a **partial-success write**, and the mechanism matters.
Rejection has to happen in the shared validation module *before* the write: a
single transaction that let the `not null` constraint fire would abort and take
every valid row with it, which is the opposite of the decided behaviour. The
`not null` columns are the backstop against a bad writer, not the thing that
produces the user-facing rejection list. The per-row rejection shape the client
needs in order to name the rejected players is an error-and-response convention,
and belongs to ticket 12.

### No cascade can reach a player from the formation side

There is no foreign key from any formation-side table into `players`. The only
cascades that reach a player row originate at `clubs` and, through ADR 0001, at
`auth.users`. Deleting a formation or a position cascades into `depth_slots`
and stops there. Deleting a player cascades outward into its slots and sell-list
entries — which is the deliberate act whose confirmation names them.

The anti-goal is therefore closed structurally, not by convention.

### A depth slot row is a filled slot, and the uniqueness rules are constraints

`unique (formation_position_id, player_id)` is the note's "may not appear twice
within one position". `unique (formation_position_id, rank)` is one player per
depth rank. Occupying slots at several positions within one formation stays
legal precisely *because* uniqueness is scoped to the position rather than the
formation, and "counts once toward squad size" is a `distinct player_id` query,
not a constraint.

Rejected: a `depth_slots` table carrying rows for empty slots, which then has to
be kept in step with `formation_positions.depth`. An unfilled slot is the
absence of a row; the configured depth says how many the UI draws.

### `club_id` is denormalised down every squad table, pinned by composite FKs

ADR 0001's trick, one level deeper. Every squad table carries `user_id` (for a
join-free RLS predicate) and `club_id`, each pinned to its parent by a composite
foreign key against a `unique (id, club_id)` on that parent.

This is what makes a depth slot referencing **another club's player**
impossible: `(player_id, club_id)` → `players (id, club_id)` and
`(formation_position_id, club_id)` → `formation_positions (id, club_id)` must
agree on the same club. The cost is two denormalised columns on eight tables,
accepted because it is one rule applied uniformly and it removes the worst bug
class in the schema.

### The role and slot catalogue lives in the database as seeded reference tables

Reversed from the session's initial recommendation on the author's call
(2026-11-07). The catalogue — 24 slot codes, 10 position groups, 50
in-possession roles, 37 out-of-possession roles, sourced from
`FM Squad Planner/fm26-roles.json` — becomes `position_groups`, `slot_codes`,
`in_possession_roles` and `out_of_possession_roles`, with `playing_time_categories`
and `countries` alongside them.

What this buys, which unchecked text could not: the note's rule that roles are
**filtered to those valid for that position** becomes a foreign key.
`formation_positions` carries `position_group` pinned to its `slot_code` by a
composite FK, and the two role columns reference `(position_group, name)` — so a
role invalid for its position cannot be stored at all.

These six tables deliberately break **both** of ADR 0001's cross-cutting rules:

- **Natural keys, not client-generated UUIDs.** The code *is* the identity;
  a uuid would add a second one.
- **No `user_id` and no owner-scoped RLS.** They are read-only reference data
  shared by every user, so ticket 08 needs a second policy shape —
  read-to-any-authenticated-user — distinct from every other table.

### Positions become a join table, not an array

A direct consequence of the decision above: a `text[]` cannot carry a foreign
key, so enforcing position codes against `slot_codes` requires either a trigger
or a join table. `player_positions` is the join table.

It also makes position-group coverage statistics a plain join rather than array
unnesting. The cost is a table and a collection in the client mirror instead of
an array field.

`player_positions` carries **no uuid and no `updated_at`**: it is set
membership, not an entity. A row is present or absent, so there is no state for
a last-write-wins comparison to arbitrate. Ticket 09 therefore has to treat a
player's position set as replaced wholesale with the player, not merged
row-by-row.

### Closed app-defined vocabularies stay checked text; external ones get tables

Postgres enums are rejected for the same reason as in ADR 0001: a value can be
added easily but not dropped or renamed without a rebuild, and checked text
lets the database and the shared validation module agree on one spelling.

The dividing line between a CHECK and a reference table is **ownership**:

- `current_ability_scale`, `ownership`, `contract_type`, `homegrown_status`,
  `availability`, `hierarchy`, `priority`, `wage_period` are closed and
  *ours* — the schema's meaning depends on them, since depth-risk rules branch
  on `loaned_out` and the registration counter branches on homegrown status.
  Checked text.
- Slot codes, roles, playing-time categories and countries are *external*
  vocabulary owned by the game or by ISO. Reference tables.

### Money is `numeric(14,2)`; a NULL wage is meaningful; currency is presentational

Not integer minor units — that advice applies to money being transacted, while
this app displays figures FM reports and sums them once. `numeric` is exact and
mirrors the client's number with no ×100 convention to get wrong.

A NULL `wage_amount` means **no wage** (amateur, some youth contracts) and is
distinct from `0`, because the note counts those players separately rather than
folding a zero into the wage bill. Wage amount and period are co-null.

Transfer value is two co-null columns with `high >= low`, not a `numrange`,
because the client mirror is two numbers and no range operator is needed.

**Currency is a display preference, not a property of any amount** (author's
call, 2026-11-07). `saves.display_currency` defaults to `GBP`; no amount is
converted and no arithmetic depends on it. Save-level rather than club-level
because the author described one choice the user makes, and a presentational
label does not need to vary per club. If a journeyman ever wants per-club
labels, the column moves to `clubs` without touching any amount.

### A signed target stays signed even if the player is deleted

`transfer_plan_targets` carries both `signed_at` and `signed_player_id`, with
`check (signed_player_id is null or signed_at is not null)`.

Deriving "signed" from the link alone would be a single source of truth, but the
link is `on delete set null`: deleting the player would silently revert the
target to outstanding and destroy the record of what actually happened, which is
the one thing the note says that list exists to preserve. A partial unique index
on `signed_player_id` enforces that the same target cannot be signed twice and
that two targets cannot claim one player.

### Sell list and buy list are two tables

A sale references an existing player; a target is a free-text name that may
later *produce* one. One table with a discriminator would leave half its columns
nullable per row and need a CHECK matrix to keep the two shapes apart.

## Amendments to ADR 0001

Two columns are added to spine tables. Neither contradicts ADR 0001; both
extend it, and the pointer follows its established pattern.

- **`saves.display_currency text not null default 'GBP'`** — presentational
  only, per the money decision above.
- **`clubs.active_formation_id`** — a stored pointer with a composite foreign
  key to `formations (id, club_id)` and
  `on delete set null (active_formation_id)`, exactly like ADR 0001's active
  club and active season. Added on the author's call (2026-11-07). The session
  had argued the active formation was client-local UI state; making it server
  state means depth-risk analysis is evaluated against a formation the server
  knows, and it is consistent with the other two pointers rather than a third
  kind of thing.

## Consequences

- **The abbreviation catalogue is missing.** `players.best_role` holds FM's
  suggested role *abbreviated* (`NGK`, `NCB`, `CHF`), and the note says it
  pre-fills the in-possession role when a player is first slotted. But
  `fm26-roles.json` contains only full role names, so there is no
  abbreviation-to-role mapping to seed and no foreign key to point at.
  `best_role` stays unchecked text until that mapping is captured; the pre-fill
  behaviour cannot be implemented without it.
- **Two reference tables have no seed data yet.** `playing_time_categories`
  (FM's agreed-playing-time categories, never transcribed into the design note)
  and `countries` (ISO 3166-1 alpha-2). Both are declared here; capturing the
  rows is a build-time prerequisite, and the columns referencing them are
  nullable so a player can be stored before either is complete.
- **Priority values are invented.** `high`/`medium`/`low`. The note says
  transfer targets carry "priorities" without enumerating them.
- **Tombstones now span fifteen tables.** The gap flagged in ADR 0001 — deletes
  do not propagate under last-write-wins — applies to all of these. Ticket 09's
  decision, noted again because the surface has grown.
- **Ticket 08 needs two policy shapes**, not one: owner-scoped for user data,
  read-only-to-any-authenticated-user for the six reference tables.
- **Nothing was applied.** No `supabase/migrations/`, no DDL run against
  `flgdmhcsvahosifkfopg`. This effort produces decisions.

## Amended by

- **ADR 0006 (conditional writes)** adds `version bigint not null default 1`
  to every table carrying `updated_at`, and makes the shared trigger fire
  `before insert or update` and set `version`. `player_positions` and the
  reference tables are unchanged. The "tombstones now span fifteen tables"
  consequence above is answered without tombstones: an update with a base
  version against a missing row is refused as gone.
- **ADR 0014 (Kinde as the identity provider)**: the cascade that reaches a
  player through ADR 0001 now starts at the `users` mirror table, not at
  `auth.users`. No other change.
- **Client ADR 0023 (the transfer planner), 2026-11-14**: a target is a
  name, a position, or both. `transfer_plan_targets.name` becomes nullable,
  keeping its non-blank check for when it is set, and the table gains
  `check (name is not null or position_group is not null)`. No backfill is
  needed, because every existing row has a name. The shared package mirrors
  both checks from `0.5.0`, which moves the wire to 3. Ticket 07's DDL is
  amended to match.
- **Client ADR 0030 (a target's expected wage), 2026-12-18**:
  `transfer_plan_targets` gains `expected_wage_amount numeric(14,2)` and
  `expected_wage_period` (the `wage_period` vocabulary), both nullable, set
  together or not at all, as `players.wage_amount` and `wage_period` are.
  Migration 0012 adds them with no backfill. The shared package mirrors the
  pairing from `0.6.0`, which moves the wire to 4.
- **Server v1 ticket 05 (the schema build), 2026-11-15**:
  `transfer_plan_targets` also gets `foreign key (position_group) references
  position_groups (name)`. The composite `(position_group, in_possession_role)`
  FK is MATCH SIMPLE, so a target with a position and no role would otherwise
  hold an unchecked group.
