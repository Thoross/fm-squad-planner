# Issue tracker: Local Markdown (outside the repo)

Issues and specs (you may know a spec as a PRD) for this repo live as markdown files in an **external directory outside this repo**:

```
$FM_VAULT/Client Issues/
```

Referred to below as `$ISSUES`. **The path contains spaces — always quote it in shell commands** (`"$ISSUES/<feature-slug>"`). This directory is **not** inside the working tree and is **not** version-controlled with the code.

**`$FM_VAULT` is a real environment variable and the vault's location is never committed.** No file in this repo may name the vault by an absolute system path: an absolute path hardcodes one machine and one account name into shared files, breaks for any other clone, and makes the vault un-relocatable without a commit in both repos. The vault is outside version control precisely because its location is local configuration, so that is where the path lives.

It is an **Obsidian vault** (`FM Squad Planner`), shared with the server-side issues in `Server Issues/` and the `FM Squad Planner — Design.md` design note. Issue files are therefore also vault notes: prefer Obsidian-friendly markdown, and link to related notes with `[[wikilinks]]` where it helps.

## Where `$FM_VAULT` comes from

Set per clone in `.claude/settings.local.json`, which is gitignored:

```json
{
  "env": {
    "FM_VAULT": "/absolute/path/to/FM Squad Planner"
  }
}
```

`.claude/settings.local.json.example` records that shape. The variable is then set for every tool call in this project, so `"$FM_VAULT/Client Issues"` resolves without anyone retyping a path.

**If `$FM_VAULT` is unset, say so and stop — do not substitute a literal path**, and do not fall back to `.scratch/`. An unset variable is a one-line fix for the author; a hardcoded path is a commit that has to be found and reverted later.

Vault-internal links are unaffected: Obsidian `[[wikilinks]]` use vault-relative paths and were never absolute.

## This overrides the skills' default location

Some skills name `.scratch/` directly in their own text — notably `to-tickets` ("write one file per ticket under `.scratch/<feature-slug>/issues/...`") and `ask-matt`. **This file wins.** Wherever a skill says `.scratch/`, read it as `$ISSUES/`. Do not create a `.scratch/` directory in this repo.

## Conventions

- One feature per directory: `$ISSUES/<feature-slug>/`
- The spec is `$ISSUES/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `$ISSUES/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` — never a single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

Because the tracker is outside the repo, an issue file should name the repo and branch it relates to in its body — the directory path no longer implies it.

## Cross-repo features

This project is split across two repos — `fm-squad-planner-server` and `fm-squad-planner-client` — whose issues share one vault as `Server Issues/` and `Client Issues/`. A feature that spans both halves follows two rules.

**1. Same slug in both folders.** A cross-repo feature uses an identical `<feature-slug>` on each side: `Client Issues/<feature-slug>/` here and `Server Issues/<feature-slug>/` in the server repo. Don't invent a different slug per repo, and don't suffix it with the repo name — the folder already says which half it is.

**2. Paired specs link to each other.** Each `spec.md` of a cross-repo feature carries a `Counterpart:` line directly under its title, pointing at the other half:

```
Counterpart: [[Server Issues/<feature-slug>/spec]]
```

Use the **full vault-relative path** in the wikilink, not a bare `[[spec]]`. Every feature's spec is named `spec.md`, so a bare link is ambiguous across the vault and Obsidian will resolve it to the wrong note.

**Numbering is per repo.** Ticket numbers restart at `01` in each folder, so `03` here and `03` in the server repo are unrelated tickets. A blocking edge that crosses repos therefore cannot use a bare number — write it as a wikilink instead:

```
Blocked by: 02, [[Server Issues/<feature-slug>/issues/05-<slug>]]
```

Resolve a cross-repo blocker by reading that file's `Status:` line, the same test as a local blocker.

**Only create what exists.** If a feature touches just one half, leave the other folder alone — no empty counterpart directory, no `Counterpart:` line.

## When a skill says "publish to the issue tracker"

Create a new file under `$ISSUES/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly. A bare number like `03` means `$ISSUES/<feature-slug>/issues/03-*.md` for the feature under discussion.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `$ISSUES/<effort>/map.md` — the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `$ISSUES/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `$ISSUES/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins. **But a `Blocked by:` entry may be a wikilink to another effort's ticket** (see *Cross-effort coordination*), so this folder alone is not sufficient — derive the frontier with the script instead.
- **Claim**: set `Status: claimed` **plus `Claimed-by:` and `Claimed-at:`** (ISO, e.g. `2026-11-07T16:30:00`) and save before any work. `Status: claimed` alone cannot distinguish two concurrent sessions, and a claim left by a dead session would hold the frontier shut forever; with an owner and a timestamp a stale claim can be spotted and released.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.

## Cross-effort coordination

The vault holds **one effort per `<Folder>/<effort>/map.md`**, and efforts block
on each other by wikilink, so no single folder shows the true frontier. A script
in the vault root derives it live from the ticket files:

```sh
cd "$FM_VAULT" && ./wayfinder-status.py
```

It prints the cross-effort frontier, claims with their age, blockers (marking
cross-effort ones), and warnings — including a resolved ticket missing its
pointer in `map.md`, a claim with no owner, and a dangling or broken blocker.
`--write` regenerates `TRACKER.md`, a **generated** Obsidian-browsable view that
is safe to delete and never edited by hand.

The script holds no state: it is a query, not a store, so it cannot go stale and
no session has to update it. It lives in the vault rather than in either repo so
both repos' sessions reach it by one path, which also means it is **not
version-controlled** — recreate it from
`FM Squad Planner/Wayfinder — coordination.md` if it is lost.

Full conventions — the claim fields, how to patch `map.md` without clobbering a
concurrent session, recording a cross-effort resolution on **both** maps, and
why research subagents need worktree isolation — are in that same vault note.

**Research subagents must use worktree isolation.** An agent that checks out
`research/<name>` in the main working tree leaves the repo on that branch when
it finishes, which has already cost this repo its `CLAUDE.md` and
`docs/agents/` for a spell — and with them the override that points issues at
the vault rather than `.scratch/`.

## Access note

Agents working in this repo may have the repo as their only working directory, in which case reads and writes under `$ISSUES` are outside it and may need approval or an added working directory. If a tool refuses the path, say so rather than silently falling back to `.scratch/`.
