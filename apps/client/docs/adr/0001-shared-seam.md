# ADR 0001 — The shared seam: where validation lives and how two repos share it

Status: Accepted
Date: 2026-11-07
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/02-shared-seam-validation.md`
Binds: `fm-squad-planner-client`, `fm-squad-planner-server`,
`fm-squad-planner-shared`

## Context

The design note asserts two things that cannot both be literally true:
validation lives in one place, and local mode works with no account and no
network. If only the API holds the rules, local mode has none. If local mode
holds them too, they exist twice — which is what the API layer was meant to
prevent.

The split into two repos and two deployments, made after the note was written,
turns this from an architectural nicety into a packaging problem.

The note's own reasoning narrows it. Its stated enemy is **drift** — "rather
than being duplicated in client code that a user can edit" — not a client that
applies rules. Every decision below follows from reading "one place" as *one
home per rule* rather than *one location for all rules*.

## Decision

### Rules split into three groups

The test: **can the rule be applied with only the save in front of you, with no
session and no other user's rows?**

- **Group A — one record is enough.** Field shapes; the closed vocabularies;
  stars 0–5 in half steps; `ceiling >= floor`; an ability never existing without
  its scale; a season's label and date range; a wage budget's period; positions
  drawn from the catalogue.
- **Group B — one save is enough.** Cross-entity invariants: a depth slot
  pointing at a player in the club; a formation position's roles valid for its
  position group; a signed target pointing at a real player; no player holding
  two ranks in one formation position.
- **Group C — the server is necessary.** Ownership against the session, the
  per-user storage cap, uniqueness across a user's saves, rate limits.

**Groups A and B are shared; Group C is server-only.** Group B is the
non-obvious half: it looks like server work and is not, because a local user
holds a complete save in the browser. Local mode is not a degraded validator.

### Three layers, each with one job

1. **The shared package reports** — decides acceptability, produces the
   user-facing rejection list. Runs client-side in local mode, server-side on
   every write.
2. **The API authorises** (Group C) **and re-validates every write** with the
   same package. No fast path: the browser is the only client, and
   client-generated UUIDs plus upsert semantics mean a stale or tampered client
   could otherwise persist bad rows permanently under someone's account.
3. **The DDL guarantees integrity** — the backstop argued for in the server
   repo's ADR 0002. It never produces a user-facing message; a constraint
   violation reaching a user means layers 1 and 2 both had a bug.

The **per-row rejection shape lives in the package**, because it must serve both
the local review screen with no server and the API's error body. The server's
ticket 12 decides only the HTTP envelope.

### The server is TypeScript on Node 26

Fixed because a shared TypeScript module is impossible otherwise. `mise.toml` in
the server repo already pinned Node 26, so this ratifies a half-made
commitment. **The API framework is deliberately not decided** — it interacts
with the session model and the endpoint surface, and nothing about sharing a
module depends on it.

### Sharing: a private package in its own repo

**`@thoross/fm-squad-planner-shared`, GitHub Packages, repo
`Thoross/fm-squad-planner-shared`.** Author's call over a vendored copy with a
CI hash check.

- **Zod v4**, with every closed vocabulary defined **once** as an `as const`
  array that both the schema and the type derive from, and a test diffing those
  arrays against the DDL's checked text.
- **Compiled ESM plus `.d.ts`**, ESM only, subpath `exports` for `.`,
  `./catalogue`, `./import-format`. The client could consume raw TypeScript; the
  server cannot be relied on to, since Node's type stripping does not apply
  inside `node_modules`.
- **`fm26-roles.json` moves into the package**, gaining a version-controlled
  home for the first time. Its accessor must encode that values are
  single-element arrays and that a role's identity is (position group, role).
- **`npm link` via `mise run link` / `mise run unlink`**, with
  `optimizeDeps.exclude` in the client's Vite config and `tsc --watch` in the
  package. Never committed, so CI and both deploy builds always install the
  published artifact.
- **Exact pins, `0.x`, minor bump per change, published from CI on a tag** with
  Actions' native `GITHUB_TOKEN`.
- **A CI check that both consumers pin the same exact version.**

### Product behaviour: mode follows the live save

Replacing the design note's wording:

- **Creating an account prompts** the user to upload their local save.
- **Declining keeps the local save, and it stays live.**
- **Mode follows the live save, not the session.** Upload is the **only**
  transition between modes. The storage interface asks *where is the live save?*
- A live local save carries a warning that it exists only in this browser and
  that clearing browser data destroys it permanently. The prompt is re-offerable.
- **Sign-out clears only what came from the account.**

### "No feature is account-only" restated

**No *planning* feature is account-only. An account adds durability, multiple
saves, and access from more than one browser — it never unlocks a feature.**

## Consequences

**Accepted costs.** Every rule change is a version bump, a publish, two installs
and two deploys. Both consumers need a **classic** PAT with `read:packages` —
fine-grained PATs still do not cleanly cover npm registry reads — and that PAT
also carries `repo` read, so it is broader than ideal. Both repos need a
committed `.npmrc` scoping `@thoross` to `npm.pkg.github.com`.

**The two consumers install that PAT differently.** Server ADRs 0003 and 0004,
landed concurrently with this decision on branch `docs/neon-and-cloud-run`, move
the database to Neon with Managed Better Auth and ship the API as a **container
on Cloud Run** rather than a Vercel project. The API's build therefore takes the
PAT at **Docker image build time** as a BuildKit secret mount, with Secret
Manager as its home. An `.npmrc` copied into an image layer would publish the
credential to anyone able to pull the image, so that is ruled out explicitly.

**The client's half of that was overstated here.** This section originally read
"the client's build takes the PAT as a Vercel environment variable", which
presumed Vercel — and Vercel is itself downstream of whether the client stays a
static SPA, which is still open (`$FM_VAULT`, Client Issues, *Static SPA or
server-rendered: does account management force a server?*). A static SPA belongs
on CDN hosting; a server-rendered client belongs in a container beside the API,
and would then take the PAT exactly as the API does. What this ADR requires is
only that **the build obtain the token without committing it and without baking
it into a pullable image layer**. Which host supplies it is that ticket's to
settle, not this one's.

*Settled by ADR 0011 (2026-11-10):* the client is a static SPA (ADR 0008)
built in GitHub Actions and served by Cloudflare. Its workflow installs the
package with its own `GITHUB_TOKEN` after the package grants the repo read
access, so **the client's build needs no PAT at all** and the asymmetry above
reduces to: the API takes a PAT through a BuildKit secret mount, the client
takes none.

**The drift guard did not disappear, it moved.** A package relocates drift from
two copies of the code to two versions of the dependency. Exact pins plus the
version-match CI check are what replace the vendored route's hash check;
**without them this mechanism is weaker on drift than the option it was chosen
over**, since two deployments install independently at different times.

**One-mode-at-a-time survives.** There are still only two modes and one live
backing, so the two storage implementations never run at once. Only the selector
changed, from auth state to where the live save is. The storage interface
contract inherits that.

**A pre-flight is now required.** The storage cap is the one invariant that is
unenforceable locally and becomes enforceable at upload, so the API must expose
the limit rather than only enforcing it on write, and the check must happen
before the account is created or the save is moved.

> **Narrowed by ADR 0010 (2026-11-10):** the check must happen before the save
> is moved. "Before the account is created" guarded the automatic upload; under
> a prompt, a refusal leaves the local save live, and the cap is per user.

**Work this implies** is tracked as
`Client Issues/client-half/issues/14-create-shared-package.md`.

**The design note is now stale in four further places** — signing in uploading
the save, signing out clearing it, "no feature is account-only", and the
repository path. Amending it is deliberately deferred to the server map's fog
item on whether the note is amended or forked.

## Alternatives considered

- **Vendored copy with a CI hash check** (the session's recommendation). One
  repo owns the source, the other holds a copy, both CIs fail on a hash
  mismatch. No registry, no tokens, no build plumbing, and drift impossible to
  merge — at the cost of a literal duplicate and two commits per change.
  Rejected by the author in favour of a real published artifact.
- **Public npm.** Removes all registry auth, and nothing in the package is
  secret. Rejected: the author chose to keep it private.
- **Git submodule or subtree.** Worst local ergonomics; private submodules are
  genuinely fiddly on hosted build platforms.
- **Duplication pinned by contract tests.** Weakest against drift — behaviour
  diverges anywhere the fixtures do not reach, which is the failure mode the
  note exists to prevent.
- **A subfolder of the client repo rather than its own.** Would make the server
  depend on the client repo, backwards from the note's architecture, and needs a
  path-filtered publish workflow.
- **Valibot instead of Zod.** Smaller bundle via per-validator tree-shaking;
  not worth the ecosystem on a desktop app that loads once.
- **Relying on DDL alone server-side**, with the package client-only. Rejected:
  the server's ADR 0002 states that a CHECK constraint is an integrity
  guarantee and not validation, and import's partial-success behaviour requires
  rejection *before* the write.
