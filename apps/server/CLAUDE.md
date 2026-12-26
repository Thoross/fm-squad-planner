# fm-squad-planner-server

## Agent skills

### Issue tracker

Issues and specs live as local markdown **outside this repo**, under `$FM_VAULT/Server Issues/` — not GitHub Issues, and not `.scratch/`. That directory is an Obsidian vault shared with the client and infra repos' issues. This overrides any skill that names `.scratch/` directly. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, used verbatim: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Recorded as the `status:` key in each issue file's front matter. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` plus `docs/adr/` at the repo root, both created lazily.

The **glossary is shared with the other repos** and lives in the same Obsidian vault as the issues, at `$FM_VAULT/FM Squad Planner — Glossary.md` — not in `CONTEXT.md`. Use its terms verbatim; edit terms there, and keep only repo-specific notes in `CONTEXT.md`. See `docs/agents/domain.md`.

### Test layout

Every test goes under `specs/`, never under `src/`. A test's path mirrors the
module it covers: the test for `src/db/client.ts` is
`specs/db/client.test.ts`. Import the code under test through the `@/` alias
with a `.ts` extension (`import { createDb } from '@/db/client.ts'`), not a
relative path. Code under `src/` does the opposite and uses relative `.js`
imports: `tsc` leaves `@/` unrewritten, so the built server would not start.
Oxlint enforces this, from the root `vite.config.ts`. `vitest.config.ts` runs only `specs/**/*.test.ts`, and
`specs/layout.test.ts` fails if a test turns up under `src/`.

### Test coverage

`src/` is held at 100% statements, branches, functions and lines, enforced by
the thresholds in `vitest.config.ts`. CI enforces it in the `server-database` job,
the only one that gives the specs a Postgres. The database specs skip without
`TEST_DATABASE_URL`, `APP_DATABASE_URL`, `SWEEPER_DATABASE_URL` and
`PGBOUNCER_APP_URL`. Locally, `compose.yaml` provides that database: a
Postgres and PgBouncer set up the way CI sets them up, holding `fmsp` for the
specs and `fmsp_dev` for development. `mise run coverage` starts it, migrates
and seeds both databases, and runs the suite with the threshold enforced.
`mise run db` only starts it, and `mise run db-down` removes it. The
connection strings live in `.env.test` (the specs) and `.env.dev` (the API),
which are gitignored. Create them from `.env.example`. They are dotenv style, so
load one into a shell with `set -a; . ./.env.test; set +a`. Without them the database specs skip and the
total cannot reach 100%. No spec may depend on a row from `local-db/seed.sql`:
each spec creates its own data.

Process entrypoints (`src/index.ts`, `src/sweep.ts`, `src/db/migrate-cli.ts`) are
excluded and must stay wiring only: put any logic in a module they call, and
cover it there. Don't use `v8 ignore` comments to reach the number.

### Commit conventions

Commit subjects follow Conventional Commits — `<type>[(scope)][!]: <description>`,
imperative mood, no trailing period, 72 characters or fewer. Enforced by the
repo root's `.vite-hooks/commit-msg` hook (`npm install` at the root enables it)
and re-checked on pull requests, including the PR title, since a squash merge
uses it as the commit message. See `docs/agents/commit-conventions.md`.
