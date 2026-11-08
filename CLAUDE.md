# fm-squad-planner-server

## Agent skills

### Issue tracker

Issues and specs live as local markdown **outside this repo**, under `/Users/brendanbetts/Documents/FM Squad Planner/Server Issues/` — not GitHub Issues, and not `.scratch/`. That directory is an Obsidian vault shared with the client repo's issues. This overrides any skill that names `.scratch/` directly. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, used verbatim: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` plus `docs/adr/` at the repo root, both created lazily. See `docs/agents/domain.md`.

### Commit conventions

Commit subjects follow Conventional Commits — `<type>[(scope)][!]: <description>`,
imperative mood, no trailing period, 72 characters or fewer. Enforced by the
committed `.githooks/commit-msg` hook (opt in once per clone with `mise run setup`)
and re-checked on pull requests, including the PR title, since a squash merge
uses it as the commit message. See `docs/agents/commit-conventions.md`.
