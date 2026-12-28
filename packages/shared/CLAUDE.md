# fm-squad-planner-shared

The shared half of FM Squad Planner: the closed vocabularies, the entity types,
the FM role catalogue, and the Group A and Group B validators that **both**
`fm-squad-planner-client` and `fm-squad-planner-server` apply.

The client and server use it as the `@thoross/fm-squad-planner-shared`
workspace, from its built `dist/`. Why a package and not a vendored copy is
client ADR 0001 (`apps/client/docs/adr/0001-shared-seam.md`).

## This repo holds no decisions

It is an **artifact two wayfinder efforts write to**, not an effort of its own.
It therefore has **no map of its own**. The decisions that shaped it are on the
two original maps, `Client Issues/client-half/map.md` and
`Server Issues/server-half/map.md` in the vault at `$FM_VAULT`. New work on it
is a Shortcut story labelled `shared` (see the root
`docs/agents/issue-tracker.md`), and lands here as code.

The tickets behind it, in the vault:

- `Client Issues/client-half/issues/02-shared-seam-validation.md`: what the
  package is, what it holds, and how it is shared and versioned.
- `Client Issues/client-half/issues/14-create-shared-package.md`: the task
  that created it.
- `Server Issues/server-half/issues/07-squad-entities.md` and
  `05-save-spine.md`: the DDL that `test/fixtures/ddl-vocabularies.sql` copies.
- `Server Issues/server-half/issues/10-canonical-import-format.md`: what fills
  the `./import-format` subpath.

If a session wants to record a decision while working here, it goes on a
Shortcut story, not in a local issues directory.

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
imperative and 72 characters or fewer, no trailing period. The repo root's
`.vite-hooks/commit-msg` rejects anything else at commit time — `npm install`
enables it via `prepare` — and `.github/workflows/commit-lint.yml`
re-checks every commit and the PR title. Do not pass `--no-verify`. See
`docs/agents/commit-conventions.md`.

The hook runs the same checks as the infra repo's: change both or neither.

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
3. **Every change reaches two deploys.** Run `npm run build` here so the
   consumers see it. Stay on `0.x`, bump the minor for every change, and bump
   both consumers' exact pins in the same commit — `npm run check:consumer-pins`
   fails if one is left behind.
