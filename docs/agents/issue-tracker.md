# Issue tracker: Shortcut

Specs, tickets and their status live in Shortcut, in the `fm-squad-planner` workspace: <https://app.shortcut.com/fm-squad-planner>. The app monorepo and the infra repo share it. GitHub Issues are off.

The infra repo's `docs/agents/issue-tracker.md` is the other copy of this file: change both or neither. `triage-labels.md` is in any package's `docs/agents/`.

## Access

Use the `shortcut` MCP server. If a session doesn't have it, the user adds it once for every repo and signs in through `/mcp`:

```sh
claude mcp add --scope user --transport http shortcut https://mcp.shortcut.com/mcp
```

It needs **write** access to create or update stories. If the server is missing, or can only read, say so and stop. Don't write the ticket to the vault or to `.scratch/` instead, because nothing copies it to Shortcut.

## This overrides the skills' default location

Some skills name `.scratch/` directly, notably `to-tickets` ("write one file per ticket under `.scratch/<feature-slug>/issues/...`") and `ask-matt`. **This file wins.** A spec is a Shortcut epic and a ticket is a Shortcut story. Do not create a `.scratch/` directory in this repo.

## Conventions

- **Spec:** one epic per feature, whichever packages it touches, with the spec as the epic's description. A feature that spans the client, the server and infra has **one** epic.
- **Ticket:** one story per ticket, in its feature's epic. A ticket with no spec needs no epic.
- **Name:** say what the ticket does, with no number of your own. Shortcut numbers it, and `sc-123` is how commits, branches and other tickets cite it.
- **Type:** `bug` for something broken, `chore` for infra, CI and tooling, `feature` for the rest.
- **Scope labels:** `client`, `server`, `shared`, `design-system` and `infra`, the same names as the commit scopes. Give each ticket one where you can. A ticket that needs a change in shared before the client can use it is usually two tickets, with the client one blocked by the shared one.
- **Triage label:** one of the roles in `triage-labels.md`.
- **Blockers:** a "blocks" link between the two stories, never a line in the description, which goes stale. When the wait is on something outside Shortcut, add the `blocked` label and say what it is in the description.
- **Comments:** on the story. Never put a secret value in a story or a comment.

### Workflow states

- **Backlog:** not ready to start, usually because it needs an answer first.
- **To Do:** ready to start, or blocked. Check for blockers before you pick one up.
- **In Progress:** someone is working on it. Move it here before you start, so another session doesn't take it.
- **In Review:** its PR is open, or it is merged and still needs a check on staging.
- **Done:** merged, and checked where it needed checking.

## When a skill says "publish to the issue tracker"

Create the epic or the story in Shortcut, following the conventions above.

## When a skill says "fetch the relevant ticket"

Read the story from Shortcut, with its comments and its blockers. The user will normally pass a link or an `sc-` number. An older ticket goes by its old name, such as `Client 32`, `Server 21`, `Infra 22`, `FE 22` or `FA 12`: search for that name, or look it up in `$FM_VAULT/Kanban.md`.

## Tickets from before Shortcut

Tickets were markdown files in the project's Obsidian vault until 2026-12-27. The files in `$FM_VAULT/Issues/`, `Client Issues/`, `Server Issues/` and `Infra Issues/` are still there because ADRs, maps and other notes link to them. **Read them as history, and don't update them.** `$FM_VAULT/Kanban.md` lists each file with its story. The tickets in `client-half/` and `server-half/` were all resolved, and were not moved.

The vault still holds the design note, the glossary and the wayfinder maps. `$FM_VAULT` is its path, set per clone in the gitignored `.claude/settings.local.json` in the shape of `.claude/settings.local.json.example`. Its path contains spaces, so quote it in shell commands, and never commit it. If it is unset, say so and stop rather than guessing a path.

## Wayfinding operations

Used by `/wayfinder`. **A wayfinder map and its child tickets stay in the vault**, as files, because the script that finds the next ticket reads them there. The build tickets that come out of a finished map go to Shortcut.

- **Map**: `$FM_VAULT/Issues/<effort>/map.md`, with the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `$FM_VAULT/Issues/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. It opens with YAML front matter, every value quoted:

  ```yaml
  ---
  type: "research"
  status: "ready-for-agent"
  scope: "client"
  blocked-by: "03, [[Issues/<other-effort>/issues/02-<slug>]]"
  parent-map: "[[Issues/<effort>/map|<map title>]]"
  repo: "fm-squad-planner"
  branch: "main"
  ---
  ```

  `type` is `research`, `prototype`, `grilling` or `task`. `blocked-by` is `"None"` when it can start at once.
- **Blocking**: a ticket is unblocked when every file in its `blocked-by` is `resolved`.
- **Frontier**: run `cd "$FM_VAULT" && ./wayfinder-status.py`. Don't scan one folder, because a blocker may be in another effort.
- **Claim**: before any work, set `status: "claimed"` **plus `claimed-by`** (`"<model> <session id>"`) **and `claimed-at`** (ISO, e.g. `"2026-12-16T16:30:00"`), and save. Without an owner and a time, a claim left by a dead session can't be spotted.
- **Resolve**: append the answer under an `## Answer` heading, set `status: "resolved"`, and add `resolved-by` and `resolved-at`. Then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.

`$FM_VAULT/Wayfinder — coordination.md` has the full conventions, including how to patch `map.md` without clobbering another session.

**Research subagents must use worktree isolation.** An agent that checks out `research/<name>` in the main working tree leaves the repo on that branch when it finishes.
