# Context — fm-squad-planner-server

The API and database half of FM Squad Planner, a squad-depth planning companion
for Football Manager. The client is a separate repo and a separate deployment:
`fm-squad-planner-client`.

Product behaviour is decided in the vault note `FM Squad Planner — Design`.
Server decisions are tracked in `Server Issues/server-half/map.md` in the same
vault (see `docs/agents/issue-tracker.md`), and architectural decisions land in
`docs/adr/`.

## Glossary

The domain vocabulary is **shared with the client** and lives in the vault:

```
$FM_VAULT/FM Squad Planner — Glossary.md
```

Read it before naming a domain concept here, and use its terms verbatim. If a
term needs adding or changing, edit that note — not a copy in this repo — so
both halves move together.

This file holds only what is specific to the server half.

## Server-side notes on shared terms

Where the glossary's terms land in the schema. The definitions themselves are
the glossary's.

- **Season.** The no-overlap rule within a club is enforced by an exclusion
  constraint.
- **Active club / season / formation.** The stored pointers are kept inside
  their own parent by composite foreign keys.
- **Snapshot.** Stored as a single JSONB blob row per save rather than
  duplicated rows across every table.
- **Player.** No foreign key reaches a player from the formation side, which is
  what makes a formation edit unable to destroy one.
- **Catalogue.** Seeded into the database; these tables carry natural keys
  rather than client-generated UUIDs and no `user_id`.

## Cross-cutting rules

These bind every table, not just the spine. The first three are the shared
invariants from the glossary, stated as schema rules.

- **Client-generated UUIDs.** Primary keys carry no database default — the
  server preserves whatever the client created, so an upload is an upsert.
- **Last write wins, per entity, on the server's clock.** Every row carries an
  `updated_at` that the server sets.
- **One storage interface, two implementations.** The server shape must be one
  a browser-local store can mirror closely.
- **`user_id` on every table**, pinned to its parent's owner by a composite
  foreign key, so row-level security is a single-column predicate with no join.
- **Reference data is the exception to the UUID and `user_id` rules.** The
  catalogue tables are read-only data shared by every user, so they need a
  different row-level-security shape from every other table.
- **Set-membership tables carry no UUID and no `updated_at`.** A row in
  `player_positions` is present or absent; there is no state for
  last-write-wins to arbitrate, so a player's position set is replaced
  wholesale with the player.
