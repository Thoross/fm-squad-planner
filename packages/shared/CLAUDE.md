# fm-squad-planner-shared

The shared half of FM Squad Planner: the closed vocabularies, the entity types,
the FM role catalogue, and the Group A and Group B validators that **both**
`fm-squad-planner-client` and `fm-squad-planner-server` apply.

Published as `@thoross/fm-squad-planner-shared` to GitHub Packages. Why a
package and not a vendored copy, and what that costs, is client ADR 0001
(`docs/adr/0001-shared-seam.md` in `fm-squad-planner-client`).

## This repo holds no decisions

It is an **artifact two wayfinder efforts write to**, not an effort of its own.
It therefore has **no vault issues folder and no map**. A decision about what
belongs in this package is made on one of the two maps —
`Client Issues/client-half/map.md` or `Server Issues/server-half/map.md` in the
vault at `$FM_VAULT` — and lands here as code.

If a session wants to record a decision while working here, it goes on the
owning effort's ticket, not in a local issues directory.

## Agent skills

### Triage labels

The five canonical triage roles, used verbatim: `needs-triage`, `needs-info`,
`ready-for-agent`, `ready-for-human`, `wontfix`. See
`docs/agents/triage-labels.md`.

### Domain docs

The **glossary is shared with both consumers** and lives in the Obsidian vault
at `$FM_VAULT/FM Squad Planner — Glossary.md` — never a copy in this repo. Use
its terms verbatim: this package is where the vocabulary becomes code, so a
synonym introduced here propagates to both halves. See `docs/agents/domain.md`.

This repo has no `CONTEXT.md` of its own yet and no `docs/adr/`: the decisions
that shaped it are recorded in the consumers' ADRs, and `CONTEXT.md` here would
duplicate them.

## Commits

**Conventional Commits, enforced.** `<type>[(scope)][!]: <description>`, subject
imperative and 72 characters or fewer, no trailing period. `.githooks/commit-msg`
rejects anything else at commit time — `npm install` enables it via `prepare`,
or `mise run setup` once per clone — and `.github/workflows/commit-lint.yml`
re-checks every commit and the PR title. Do not pass `--no-verify`. See
`docs/agents/commit-conventions.md`.

The hook is **byte-identical** to both consumers': change all three or none.

## Three things to know before changing code here

1. **One spelling per vocabulary.** Every closed vocabulary is one `as const`
   array in `src/vocabularies.ts`, with the Zod schema and the type derived from
   it. Never re-spell a value inline: server ADR 0002 stores these as _checked
   text_, and `test/vocabularies-match-ddl.test.ts` is the only place a
   disagreement with the database is catchable. **Change the DDL fixture in the
   same commit as the array.**
2. **Group C is not welcome here.** Ownership of a save, the per-user storage
   cap, uniqueness across a user's saves, rate limits — anything needing a
   session — belongs to the API's authorisation layer. A rule that cannot be
   applied by a local user with one save in the browser does not go in this
   package, or local mode becomes a degraded validator.
3. **Every change is a version bump, a publish, two installs and two deploys.**
   Stay on `0.x`, bump the minor for every change, and remember the consumers
   pin exactly — `npm run check:consumer-pins` is what stops one of them being
   left behind.
