# Issue tracker: Local Markdown (outside the repo)

Issues and specs (you may know a spec as a PRD) for this repo live as markdown files in an **external directory outside this repo**:

```
/Users/brendanbetts/Documents/FM Squad Planner/Client Issues/
```

Referred to below as `$ISSUES`. **The path contains spaces — always quote it in shell commands** (`"$ISSUES/<feature-slug>"`). This directory is **not** inside the working tree and is **not** version-controlled with the code.

It is an **Obsidian vault** (`FM Squad Planner`), shared with the server-side issues in `Server Issues/` and the `FM Squad Planner — Design.md` design note. Issue files are therefore also vault notes: prefer Obsidian-friendly markdown, and link to related notes with `[[wikilinks]]` where it helps.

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
- **Frontier**: scan `$ISSUES/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.

## Access note

Agents working in this repo may have the repo as their only working directory, in which case reads and writes under `$ISSUES` are outside it and may need approval or an added working directory. If a tool refuses the path, say so rather than silently falling back to `.scratch/`.
