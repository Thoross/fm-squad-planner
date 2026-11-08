# fm-squad-planner-client

## Agent skills

### Issue tracker

Issues and specs live as local markdown **outside this repo**, under `/Users/brendanbetts/Documents/FM Squad Planner/Client Issues/` — not GitHub Issues, and not `.scratch/`. That directory is an Obsidian vault shared with the server repo's issues. This overrides any skill that names `.scratch/` directly. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, used verbatim: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` plus `docs/adr/` at the repo root, both created lazily.

The **glossary is shared with the other repo** and lives in the same Obsidian vault as the issues, at `/Users/brendanbetts/Documents/FM Squad Planner/FM Squad Planner — Glossary.md` — not in `CONTEXT.md`. Use its terms verbatim; edit terms there, and keep only repo-specific notes in `CONTEXT.md`. See `docs/agents/domain.md`.

## Commits

**Conventional Commits, enforced.** `<type>[(scope)][!]: <description>`, subject imperative and 72 characters or fewer, no trailing period. `.githooks/commit-msg` rejects anything else at commit time — `npm install` enables it via `prepare` — and `.github/workflows/commit-lint.yml` re-checks every commit and the PR title. Get it right first time; do not pass `--no-verify`. Types, scopes and the rules the hook cannot check are in `docs/agents/commit-conventions.md`. The hook is byte-identical to the server repo's: change both or neither.
