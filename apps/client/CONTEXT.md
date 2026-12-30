# Context — fm-squad-planner-client

The browser half of FM Squad Planner, a squad-depth planning companion for
Football Manager. SvelteKit SPA; the API is a separate repo and a separate
deployment: `fm-squad-planner-server`.

Product behaviour is decided in the vault note `FM Squad Planner — Design`.
Client decisions were mapped in `Client Issues/client-half/map.md` in the same
vault. New work is tracked in Shortcut (see the root
`docs/agents/issue-tracker.md`), and architectural decisions land in
`docs/adr/`.

## Glossary

The domain vocabulary is **shared with the server** and lives in the vault:

```
$FM_VAULT/FM Squad Planner — Glossary.md
```

Read it before naming a domain concept here, and use its terms verbatim — in
code, component names, tests and UI copy. If a term needs adding or changing,
edit that note — not a copy in this repo — so both halves move together.

This file holds only what is specific to the client half.

## The shared package

The terms this glossary defines are **code** in
`@thoross/fm-squad-planner-shared`, not types declared here: the closed
vocabularies, the entity shapes, the catalogue accessor, the Group A and
Group B validators and the per-row rejection shape. The client imports them;
it does not restate them, and a second spelling of a vocabulary value in this
repo is a bug.

Group C — ownership, the per-user storage cap, uniqueness across saves, rate
limits — is the API's authorisation layer. Its rules are **not** in the package
and never reach the client, which only learns the kind and reason of a refusal
(`StorageError`). Local mode is still fully validated, which is the
point of the split (`docs/adr/0001-shared-seam.md`).

## Client-side notes on shared terms

Where the glossary's terms land in this codebase. The definitions themselves
are the glossary's. Empty for now — add an entry when a decision here gives a
shared term a client-specific shape (which store owns it, how it is rendered,
what the storage interface calls it).

- **Current ability / Potential ability — rendering.** Drawn exactly as FM
  draws them: gold, grey and hollow, with no chip, texture or extra glyph
  (client ticket 03, variant A). The non-colour channel is **text**: every
  rating has a short form (`3.5 Y`, `4 FT`, `2–4.5`) that is its accessible
  name and appears on hover and focus. Stars come in four even pixel sizes
  only, `12`/`14`/`16`/`20`, so a half star splits on a whole pixel. A stored 0
  draws, displays and reads as 0.5; comparisons use the stored value.
- **Storage interface.** One `SaveStore` contract with two implementations,
  `storage/local.ts` and `storage/remote.ts`. The selector picks one by where
  the live save is. The active save opens both, since `/saves` lists a browser
  save beside the account's, and `storage/upload.svelte.ts` is the only module
  that moves a save between them. The save and its entities take new ids on the
  way (`docs/adr/0010-local-save-upload-and-sign-out.md`). The local
  implementation keeps `version` and `revision` and refuses stale writes exactly
  as the server does. Nothing in the repo may be named
  `*.server.*` or sit under a `server/` directory
  (`docs/adr/0002-storage-interface-contract.md`).
- **Save — the active save.** One module singleton, `activeSave`, holds the
  loaded save in its `$state` field `current`. The exported instance never
  changes; loading another save reassigns the field. The shell loads the save
  once, and routes have no `load` functions for save data
  (`docs/adr/0009-routing-app-shell-active-save.md`).
- **Active club / active season.** Always `$derived` from the stored pointers,
  never copied. Switching club is an ordinary batch that writes the pointer.
  Only Advance Season and its undo move the season pointer (ADR 0009).

- **Depth risk.** A pure function in `src/lib/depth-risk/` over one
  formation's slice, built by `formationSlice(save, formation_id)`. It returns
  findings and never touches storage or Svelte. The chart analyses the open tab,
  and summaries use the active formation. Both are a full recompute in
  `$derived` (`docs/adr/0012-depth-risk-module.md`).
- **Squad statistics.** A pure function in `src/lib/squad-stats/`,
  `squadStats(squadSlice(save, club_id))`, held as one `$derived` on
  `activeSave` as `squadStats`. Ability averages come from `averageAbility` in
  `ratings/`, and an average draws through `Stars` as the `average` rating
  kind, so components never round. The screen is `/statistics`
  (`docs/adr/0018-squad-statistics.md`).
- **Depth chart — the pitch.** The chart is drawn as a pitch of
  **PositionCards**, one per formation position. A PositionCard is a formation
  position, never a depth slot: it shows the first choice only, and the
  position's depth slots are edited in the selected position's panel below the
  pitch. A drop onto a PositionCard places the player at #1
  (`docs/adr/0029-depth-chart-pitch.md`).
- **Current ability — comparison.** `src/lib/ratings/` is the only place that
  compares or sorts current ability. `compareCurrentAbility` refuses to compare
  across scales, and `byCurrentAbility` groups first-team above youth (ADR
  0012). `sameCurrentAbility` is the equality check the import's diff uses
  (ADR 0014).
- **Import.** A pure module in `src/lib/import/`. The import screen holds the
  parsed file and one decision per row, and the proposal is `$derived` from
  them and the active save, so a conflict reload recomputes it. Commit drains
  the queue and waits on one batch, never optimistically. Only the starting
  eleven is placed on a depth chart, from the import-only `selected_slot`
  (`docs/adr/0014-import-pipeline.md`).
- **Positions.** Edited on the pitch grid,
  `design-system/PositionsGrid.svelte`: one Tab stop, full size in the player
  editor and compact in the import review. A set is kept in catalogue order.
  The grid allows the empty set, and the caller refuses it at save. The pure
  rules are in `src/lib/positions/pitch.ts`: moves, toggles, and type-ahead
  in catalogue order, so `d` lands on `DC`. Wherever a set is summarised it
  is `formatPositions` in `src/lib/positions/notation.ts`, written in FM's
  notation over base positions. Same-sided prefixes merge across a prefix
  the set doesn't cover (`D/M (C)`), never across `GK` or `DM`
  (`docs/adr/0015-positions-control.md`).
- **Nation — rendering.** Picked with `design-system/NationSelect.svelte`, the
  one select over the catalogue's `NATIONS`, searched by name and alias.
  Shown with `design-system/Nation.svelte`: the flag and the name, or with
  `dense` the flag and the `short` trigramme, the name then being the tooltip
  and the screen-reader text. Flags are `flag-icons` SVGs, each its own file
  (`src/lib/nations/flags.ts` maps a code to its URL), and `Flag.svelte` asks
  for one only once it is on screen. The one select's `lead` is a snippet, so
  a flag is an image and never an emoji (`docs/adr/0013-the-nation-list.md`).

## Client-only terms

- **Shell state.** One of `booting`, `blocked`, `checking`, `empty`, `ready`,
  `outdated`. `empty` means no save is loaded and redirects to `/new`;
  `checking` means the signed-in hint is set and the session is being checked
  (ADR 0009).
- **Screen route / account route / public route.** The three kinds of route.
  Screen routes need `ready`, account routes need a session, and public routes
  (`/new`, sign-in, sign-up, the email-outcome pages) always render. All guards
  shape the UX only.
- **Season picker.** A screen-local choice of which season's budget, limits or
  transfer plan to view. It isn't in the URL, isn't stored, and isn't the
  active season. A past season picked in it is always marked as past.
- **Signed-in hint.** A `localStorage` flag, never a token, that tells boot to
  try account mode (ADR 0008).
- **Session status.** One of `unavailable` (this host has no accounts),
  `restoring` (the boot check hasn't settled), `signed-out` or `signed-in`.
  "A session starts" means the status becomes `signed-in`, whether after a
  sign-in or at boot (ADR 0025).
- **Expiry.** The session ending without the user asking, after a second
  rejection. The user is asked whether to sign in again or continue without an
  account. An unreachable sign-in host is never expiry (ADR 0025).
- **Stash.** The unsent changes to one account save, kept in the browser when a
  session expires. It belongs to one user, and is sent when that user next opens
  that save. A save can have several, one per expiry. Avoid "pending writes" for
  it: that survives only in the storage key `pending-writes`, which holds the
  list of stashes, and the type `PendingWrites`, which is one stash
  (ADR 0025 §4).
- **Finding.** One depth-risk result:
  `{ key, formation_position_id, severity, kind, ...ids }`, with severity
  `critical`, `warning` or `note`. It holds ids only, and components own the
  copy. `key` is `${formation_position_id}:${kind}` (ADR 0012).
- **Squad statistics.** One pure `squadStats(slice)` in `src/lib/squad-stats/`,
  held as a `$derived` on `activeSave`; ability averages come from `ratings/`,
  drawn as half-step stars with the exact figure in the text form
  (`avg 3.3 · 18 players`). The output holds ids and counts only
  (`docs/adr/0018-squad-statistics.md`).
- **Registration counter.** One pure `registration(players, season)` in
  `src/lib/registration/`, held as a `$derived` on `activeSave` over the
  active club and the active season only; `null` when the club has no active
  season. Season settings in `/settings` render it beside the limits and
  toggles; a past season shows no counts (`docs/adr/0021-registration-counter.md`,
  `docs/adr/0024-registration-counter-placement.md`).
- **Wage bill.** One pure `wageBill(players, season, { includeLoanedOut })` in
  `src/lib/wage-budget/`, held as a `$derived` on the `/budget` screen rather
  than on `activeSave`, because the loaned-out toggle is local to the screen.
  Every wage is normalised into the **wage budget**'s period over 52 weeks a
  year, or per week while the season has no budget. Headroom is
  `budget - total`, so below zero is an overspend. The bill measures the active
  season only; a past season in the season picker shows its budget alone.
