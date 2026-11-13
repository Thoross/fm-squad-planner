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
- **Active save.** Not a column on `saves`: one row per user in `active_saves`,
  so switching saves moves no save's `version`. The switch is unconditional.
  See ADR 0009.
- **Snapshot.** Stored as a single JSONB blob row per save rather than
  duplicated rows across every table.
- **Player.** No foreign key reaches a player from the formation side, which is
  what makes a formation edit unable to destroy one.
- **Catalogue.** Seeded into the database; these tables carry natural keys
  rather than client-generated UUIDs and no `user_id`.
- **Last write wins.** Implemented as a conditional write against a per-row
  `version bigint` that the server sets. The client echoes the version it last
  saw, and a mismatch refuses the whole batch. `updated_at` is display-only.
  See ADR 0006.
- **Batch.** One user action against one save, applied atomically, with a
  client-minted idempotency key recorded in `applied_batches`.
- **Save revision.** Lives in `save_revisions`, not on `saves`, and is bumped
  once per committed batch so a device can tell its loaded save is stale.
- **Canonical row / import.** The server never sees one. There is no import
  endpoint: the client validates, reviews and merges, and an import arrives as
  one ordinary batch. See ADR 0008.

## The shared package — wiring still to do

Validation is **not** written here. Groups A and B — field shapes, the closed
vocabularies, `ceiling >= floor`, the catalogue, the cross-entity invariants —
live in `@thoross/fm-squad-planner-shared`, a private package published to
GitHub Packages from `Thoross/fm-squad-planner-shared`. The API applies them on
**every write**: no fast path and no trusted caller, because client-generated
UUIDs plus upsert semantics mean a stale or tampered client could otherwise
persist bad rows permanently under someone's account.

Group C stays here, and only here: ownership of a save against the session, the
per-account storage cap (10 MiB and 3 saves, enforced inside the transaction;
ADR 0022), uniqueness across a user's saves, rate limits.

The decision is client ADR `docs/adr/0001-shared-seam.md` in
`fm-squad-planner-client`, from `Client Issues/client-half/issues/02`. An ADR
cross-reference in this repo is still outstanding.

**This repo has no `package.json` yet, so none of the wiring exists.** Whoever
scaffolds the API does these four things:

1. A committed `.npmrc` pointing the `@thoross` scope at
   `https://npm.pkg.github.com`.
2. **An exact pin** of `@thoross/fm-squad-planner-shared` — no `^`. The two
   halves install at different times, and a range would let the API apply a
   different rule set from the client. A CI job in the shared repo checks that
   both consumers pin the same exact version, and it fails once this repo has a
   `package.json` that does not.
3. A `mise run link` / `mise run unlink` task pair, matching the client's, for
   the sibling checkout under `~/Documents/projects/`.
4. The read credential — a **classic** PAT with `read:packages` — supplied at
   **Docker image build time as a BuildKit secret mount**, with Secret Manager
   as its home (ADR 0004). This is deliberately **not** how the client does it:
   the client is a Vercel project and takes an environment variable, while the
   API is a container on Cloud Run. **Never copy an `.npmrc` into an image
   layer** — that ships the credential to anyone who can pull the image.

Task ticket: `Client Issues/client-half/issues/14-create-shared-package.md`.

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
