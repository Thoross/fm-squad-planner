# fm-squad-planner-client

## Agent skills

### Issue tracker

Specs and tickets live in **Shortcut**, in the `fm-squad-planner` workspace shared by every package and the infra repo, through the `shortcut` MCP server — not GitHub Issues, not files in the vault, and not `.scratch/`. This overrides any skill that names `.scratch/` directly. Cite a ticket as `sc-123`. See the root `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, used verbatim: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Recorded as a label on the Shortcut story. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` plus `docs/adr/` at the repo root, both created lazily.

The **glossary is shared with the other repos** and lives in the project's Obsidian vault, at `$FM_VAULT/FM Squad Planner — Glossary.md` — not in `CONTEXT.md`. Use its terms verbatim; edit terms there, and keep only repo-specific notes in `CONTEXT.md`. See `docs/agents/domain.md`.

### Test layout

Every test goes under `specs/`, never under `src/`. A test's path mirrors the code it covers: the test for `src/lib/storage/local/migrations.ts` is `specs/lib/storage/local/migrations.spec.ts`. Import library code through the `#lib/*` subpath import in `package.json`, with a `.ts` extension (`import { migrate } from '#lib/storage/local/migrations.ts'`); the typecheck can't resolve `$lib` or an extensionless `#lib` path. Routes have no alias, so a route spec imports its page relatively (`../../src/routes/+page.svelte`). Test-only helpers and fixtures live beside the specs that use them. Vitest and Playwright only look in `specs/`, and `specs/layout.spec.ts` fails if a test turns up anywhere else.

### Design system

The tokens, the shadcn-svelte primitives and the domain components (Stars, Select, PositionsGrid, …) come from the `@thoross/fm-squad-planner-design-system` package, not `src/lib`: import a primitive from `@thoross/fm-squad-planner-design-system/ui/<name>` and everything else from the package root. Change them in `packages/design-system`; the client uses that workspace directly, with no publish. See `docs/adr/0028-design-system-package.md`.

## Commits

**Conventional Commits, enforced.** `<type>[(scope)][!]: <description>`, subject imperative and 72 characters or fewer, no trailing period. `.vite-hooks/commit-msg` at the repo root rejects anything else at commit time — `npm install` enables it via `prepare` — and `.github/workflows/commit-lint.yml` re-checks every commit and the PR title. Get it right first time; do not pass `--no-verify`. Types, scopes and the rules the hook cannot check are in `docs/agents/commit-conventions.md`. The hook runs the same checks as the infra repo's hook: change both or neither.
