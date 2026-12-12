# ADR 0031 — The API's side of the shared seam

Status: Accepted
Date: 2026-11-14
Deciders: author
Ticket: `Server Issues/v1/issues/01-scaffold-the-api-repo.md`
Cross-references: client ADR 0001, `docs/adr/0001-shared-seam.md` in
`fm-squad-planner-client`, which decides the seam. This ADR records what the
API does with it. Builds on ADR 0002 (the DDL as the backstop), ADR 0022 (the
storage cap, which is Group C) and ADR 0024 (the secrets and the BuildKit
secret mount).

## Context

Client ADR 0001 splits the rules into three groups. Groups A and B, meaning
field shapes, vocabularies, and cross-entity invariants, live in
`@thoross/fm-squad-planner-shared`. Group C, meaning ownership, the storage cap,
uniqueness across a user's saves, and rate limits, lives only here. The seam
needs an API-side record, and the scaffold ticket lists the wiring as done.

## Decision

### 1. The API re-validates every write with the shared package

- Every write runs Groups A and B through the shared package before it touches
  the database. There is no fast path and no trusted caller.
- A rejection's shape comes from the package, so the API and the client's review
  screen show the same messages. This ADR does not fix the HTTP envelope. That
  is for the endpoint ticket.
- Group C runs in this repo, inside the write's transaction where it needs to
  (ADR 0022 for the storage cap).

### 2. The DDL is the backstop, not the validator

As ADR 0002 says, a constraint violation that reaches a user means the package
check had a bug. Constraints never produce a user-facing message.

### 3. The package is pinned exactly

- `package.json` pins `@thoross/fm-squad-planner-shared` at `0.5.0`, with no `^`
  or `~`. The client and the API install at different times, and a range would
  let them apply different rules.
- The CI check that both consumers pin the same exact version lives in the shared
  repo, not here. It fails once this repo's pin falls out of step with the client's.

### 4. Credentials

- **CI** installs with the workflow's `GITHUB_TOKEN`, using `packages: read`
  (`.github/workflows/test.yml`). No PAT is needed in CI.
- **Local installs** use a developer's classic PAT with `read:packages` in their
  own `~/.npmrc`. The committed `.npmrc` only scopes `@thoross` to GitHub
  Packages.
- **Image builds** take the PAT as a BuildKit secret mount. The Dockerfile never
  copies a credential into a layer. CI builds the image without pushing and
  fails if `docker save` shows a credential in any layer.
- Secret Manager is not the home for the build credential yet, because nothing
  is provisioned (ADR 0024). Until then the only CI credential is `GITHUB_TOKEN`.

### 5. Local development links the sibling checkout

`mise run link` and `mise run unlink` match the client's tasks. The link is
local state and is never committed. CI and every deploy install the published
artifact.

## Consequences

- Every rule change in the shared package is a version bump, a publish, and
  then a pin change in both consumers. The drift guard depends on those exact
  pins and on the shared repo's CI check.
- Group C has no shared home, so the API is the only enforcer of the storage
  cap and uniqueness, and its tests must cover them.
- A bump to `@thoross/fm-squad-planner-shared` is a reviewed change to this repo
  and must land together with the client's.
