# ADR 0001 — The save spine: user, save, club, season

Status: Accepted
Date: 2026-11-07
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/05-save-spine.md`

## Context

FM Squad Planner stores a manager's saves. One save spans any number of clubs;
each club holds a season per year it was managed, and registration limits and
the wage budget are scoped to the season rather than the club. The same season
label may appear under two clubs, and seasons at different clubs may overlap,
because a manager can be sacked mid-season.

Three constraints from the design note bind the schema before any table is
drawn:

- **Every record carries a client-generated UUID**, preserved by the server, so
  uploading a local save is an upsert rather than an insert.
- **Last write wins per entity on the server's clock** — every row carries an
  `updated_at` the server sets, and client clocks are never trusted.
- **One storage interface, two implementations** (browser-local and remote
  API), so the server shape has to be one a local store can mirror closely.

The server and client are separate repos and separate deployments, so the API
reaches Postgres over the network as an authenticated user — making row-level
security the enforcement boundary rather than an in-process check.

## Decision

Three tables — `saves`, `clubs`, `seasons` — with typed columns throughout, no
JSONB in the spine, and the full DDL recorded in the ticket's answer.

### Table per entity; JSONB stays out of the spine

Seasons are rows, not a club-scoped collection. They are the FK target for
transfer plans, they carry per-season settings that must stay readable for past
seasons, and per-entity last-write-wins needs a row with its own `updated_at`.
The only JSONB in the server design is the snapshot blob, which is settled
elsewhere and is not part of the spine.

### Registration limits and the wage budget are columns on the season row

Not JSONB, and not a 1:1 side table. The toggle set is wider than the original
app's — youth and amateur contract types get their own include/exclude switches
alongside U21, U18 and loaned-out — but it is still a closed set of scalars
that is always read and written as a unit. A side table buys nothing for a
mandatory 1:1 relationship, and columns carry non-negative checks that a JSONB
bag cannot enforce.

The roadmap's league registration-rules library supplies **defaults** for these
fields, not new fields, so it does not push toward an open-ended shape. Revisit
only if per-league rules start differing in *shape* rather than in value.

### `user_id` is denormalised onto every table, pinned by a composite foreign key

Every spine table carries `user_id`, so an RLS policy is a single-column
predicate with no join and no recursion. The usual objection — that the
denormalised owner can drift from the parent's — is closed structurally: each
child references `(parent_id, user_id)` against a `unique (id, user_id)` on its
parent, which makes a mis-owned row unrepresentable rather than merely
discouraged.

Policy wording remains ticket 08's decision; this ADR only guarantees the
column and the integrity rule it rests on.

### Active club and active season are stored pointers with composite FKs

`saves.active_club_id` references `clubs (id, save_id)` and
`clubs.active_season_id` references `seasons (id, club_id)`. The composite
target is what prevents a pointer into another user's save or another save's
club — a plain single-column FK could not express it.

The rejected alternative was deriving the active season as the season with the
latest `start_date`, which cannot go stale. It was rejected because editing a
date would then silently move "the current season", while the design note treats
the current-season marker as an explicit thing Advance Season sets. The pointer
is kept honest by an exclusion constraint forbidding overlapping seasons within
one club, so the marker and the dates cannot contradict each other.

`on delete set null (active_club_id)` — the column-list form — is required
because the composite FK includes the table's own primary key, and the
unqualified `set null` would try to null it. That form is Postgres 15+; the
project runs Postgres 18.

### One active save per user is a partial unique index

`unique (user_id) where is_active`. No application-level `users` table:
`auth.users` is the user, and `saves.user_id` cascades from it, which gives the
account-deletion cascade a database-level path for the spine. A profile or quota
row, if one is ever needed, belongs to the per-user storage cap decision.

### Client-generated UUID primary keys have no default

`id uuid primary key` with no `default gen_random_uuid()`. An insert that omits
the id fails loudly instead of minting a server id the client will never learn,
which would break the upsert identity the whole sync model rests on.

## Consequences

- **Tenure dates and season dates are deliberately unconstrained relative to
  each other.** A season may span two clubs, so a club's tenure can begin
  mid-season while that club's season row carries the full user-set range. Any
  containment check would reject the sacked-mid-season case the design note
  exists to protect. This is a decision, not an omission.
- **`btree_gist` must be enabled** for the season-overlap exclusion constraint,
  which mixes `=` on a uuid with `&&` on a daterange.
- **Deletes do not yet propagate.** With client-generated UUIDs and
  last-write-wins, a row deleted on one device reappears from a stale device
  unless deletions leave tombstones. That is ticket 09's decision, but a
  tombstone column would touch every table in the spine, so it is flagged here
  rather than retrofitted.
- **Squad entities inherit these patterns.** Ticket 07's tables are expected to
  repeat the denormalised `user_id`, the composite parent FK, the defaultless
  uuid primary key and the server-set `updated_at` trigger.
- The DDL is a decision, not a migration. No `supabase/migrations/` directory
  and nothing applied to the non-prod project; this effort produces decisions,
  and standing the schema up is build work.

## Amended by

- **ADR 0002 (squad entities)** adds two columns to these tables:
  `saves.display_currency` (presentational, defaults to `GBP`) and
  `clubs.active_formation_id` (a stored pointer with a composite FK to
  `formations (id, club_id)`, following the same pattern as active club and
  active season). Neither changes a decision recorded above.
- **ADR 0006 (conditional writes)** adds `version bigint not null default 1`
  to all three tables, and replaces the `before update` trigger with
  `set_row_version()`, fired `before insert or update`, which also sets
  `version`. It also adds `save_revisions` as a one-to-one child of `saves`.
  Last-write-wins is now a conditional write against the row's version. The
  "deletes do not yet propagate" consequence above is answered without
  tombstones.
- **ADR 0014 (Kinde as the identity provider)** replaces `auth.users` with a
  mirror table, `users (id uuid primary key default gen_random_uuid(), subject
  text not null unique)`. `saves.user_id` cascades from `users.id`, so account
  deletion keeps its database-level path. The users themselves live in Kinde.
  `users.id` is server-minted, the one exception to the defaultless-UUID rule,
  because the client never creates a user.
- **ADR 0025 (Neon compute budget) and client ADR 0020 (test strategy)**,
  recorded 2026-11-13: the project runs **Postgres 18**, not 17. Neon
  provisioned 18.7 on 2026-11-13. The column-list `set null` above needs 15+, so
  the decision stands unchanged.
- **Server v1 ticket 05 (the schema build), 2026-11-15**: `btree_gist` is
  installed into its own `extensions` schema, not `public`. In `public` its
  functions would be executable by `PUBLIC` and fail ADR 0016 §6.1's lint.
  The exclusion constraint finds the default operator class by type, so
  nothing else changes.
- **Client ADR 0031 (the saves page), 2026-12-21**: `saves` gains
  `name text not null`, never blank, backfilled from `manager_name`, and
  `save_revisions` gains `edited_at timestamptz not null`, set whenever
  `revision` moves and backfilled from the newest `updated_at` among the save's
  rows. Names are not unique.
