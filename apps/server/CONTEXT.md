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
- **Snapshot.** One small validated JSONB record per save in `snapshots`,
  not a copy of the save's rows. See ADR 0021.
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

## The shared package — wiring

Validation is **not** written here. Groups A and B, meaning field shapes, the
closed vocabularies, `ceiling >= floor`, the catalogue and the cross-entity
invariants, live in `@thoross/fm-squad-planner-shared`. That package is a private
package on GitHub Packages, published from the shared repo on GitHub. The
API applies those rules on **every write**. The decision is client ADR
`docs/adr/0001-shared-seam.md` in `fm-squad-planner-client`. This repo's side is
`docs/adr/0031-shared-seam-server-side.md`.

Group C stays here, and only here: ownership of a save against the session, the
per-account storage cap (ADR 0022), uniqueness across a user's saves, and rate
limits.

The wiring that existed as a to-do list now exists:

1. **Done.** A committed `.npmrc` scopes `@thoross` to
   `https://npm.pkg.github.com`. It holds no credential.
2. **Done.** `package.json` pins `@thoross/fm-squad-planner-shared` at exactly
   `0.5.0`. The check that both consumers pin the same version lives in the shared
   repo, and is still to be built there.
3. **Done.** `mise run link` and `mise run unlink` use the sibling
   `../fm-squad-planner-shared` checkout, as the client's tasks do.
4. **Done.** The `Dockerfile` takes the classic PAT with `read:packages` as a
   BuildKit secret mount. CI's `image` job fails if any layer holds a credential.
   The PAT is only needed for local image builds. CI uses `GITHUB_TOKEN`.
   Secret Manager is not yet provisioned as a home for it (ADR 0024).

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
