# ADR 0009 — Routing, the app shell, and the active save

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/11-routing-and-app-shell.md`
Related: ADR 0002 (storage interface), ADR 0003 (local storage mechanism),
ADR 0004 (snapshots and undo), ADR 0008 (static SPA); server ADR 0001 (save
spine)

## Context

The design note leaves routing, component structure and state management to the
builder. It still constrains them: one active save per user, a save that tracks
its active club, a save type that decides whether club switching is shown, take
over a new club and Advance Season as separate actions, past clubs kept, and the
whole app usable without an account.

Earlier decisions narrowed this further:

- ADR 0008 made the client a static SPA (`ssr = false`). The docs say that
  without SSR, state in a shared module is safe.
- ADR 0002 gave this layer the in-memory `LoadedSave`, optimistic edits, a write
  queue per save, reloads after `conflict` and `invalid`, and the selector that
  picks the mode.
- Server ADR 0001 stores the active club and the active season as pointers
  (`saves.active_club_id`, `clubs.active_season_id`), each constrained to stay
  inside its own parent.

## Decision

### 1. Routes name screens, never data

The URL never carries a save, club or season id. There are three kinds of
route:

| Kind | Routes | Renders when |
| --- | --- | --- |
| **Screen** | `/` (depth chart), `/squad`, `/statistics` (ADR 0018), `/transfers`, `/budget`, `/import`, `/settings` | shell is `ready` |
| **Account** | `/saves` and account management | a session exists; otherwise redirect to sign-in |
| **Public** | `/new`, sign-in, sign-up, the email-outcome landing pages | always |

Route guards only shape the UX (ADR 0008). Authorisation belongs to the API.

What this costs: a bookmark opens whichever club is active, the back button
doesn't undo a club switch, and two tabs can't show two clubs. None of these is
a requirement, and sharing is a non-goal.

Rejected: `/club/[clubId]/…` routes. They create a second source of truth that
disagrees with the stored pointer, and they turn navigation into a write.

### 2. One module singleton holds the loaded save

One module, `active-save.svelte.ts`, exports **one instance** that never
changes. The loaded save sits in a `$state` field, `current: LoadedSave | null`.
Loading another save reassigns that field, never the export, because a
reassigned `$state` can't be exported across modules. The instance owns:

- the mode
- the selector
- the queue for each save
- optimistic application of edits
- reloads after `conflict`, `invalid`, a jump in `revision`, or a stale
  `isCurrent` result
- the `isCurrent` checks on `focus` and `visibilitychange`

**The shell loads the save once.** Routes have **no `load` functions for save
data**: every screen is a view of the same `LoadedSave` and derives from
`activeSave.current`.

The save graph is held in deep `$state`. Switching to `$state.raw` is a
measurement question, not a decision for now.

Rejected:

- **A `+layout.ts` `load` returning the save.** `data` is replaced on
  invalidation, so optimistic edits and the queue would have to live elsewhere
  anyway.
- **`createContext`.** It's safe under SSR, which we don't have, and it can't be
  reassigned either.

### 3. Active club and active season are derived, never copied

`activeClub` and `activeSeason` are `$derived` from the pointers stored in
`current`. **Switching club writes `saves.active_club_id`** as an ordinary
batch, applied optimistically, persisted and synced. Looking at a past club is
the same as switching to it, and its own `active_season_id` shows its last
season. Tenure dates only order the club list. They never choose the active
club.

### 4. The season pointer moves only through Advance Season

`clubs.active_season_id` is the current-season marker. Only Advance Season and
its undo move it. Past seasons' budgets, limits and transfer plans are browsed
with a **season picker local to the screen**, on the transfers and season
settings screens:

- It defaults to the active season.
- It isn't in the URL and isn't stored.
- It resets when you leave the screen.
- When it's on a past season, the screen says so ("Viewing 2026/27, a past
  season") and stays editable.

The squad, the depth chart and depth risk always show the active season.

### 5. Past clubs are editable

A club with `tenure_end` set keeps every screen editable. It shows a banner,
"You left Club A on 12/1/2028", and **Advance Season is hidden for it**.

Rejected: read-only past clubs. Every edit control would need gating, and it
would block fixes to old data.

### 6. Save type can be edited, and take over converts a single-club save

The save type can be changed in save settings, in both directions. It only
changes what the shell shows. In a single-club save, "Take over a new club"
is still offered: its confirm step says the save becomes journeyman, and
confirming sets `save_type = journeyman` and creates the club **in the same
batch**.

> **Amended by ADR 0019 (2026-11-13):** taking over a club asks "How will you
> start the squad?", as `/new` does (§7), and a hand-built club's preset
> formation is written in the same batch.

> **Amended 2026-11-19 (author, building client ticket 21):** take over also
> ends the tenure at every club still in post. The form asks the day you left,
> defaulting to the new tenure's start, and the same batch sets each such
> club's `tenure_end`. Nothing else sets `tenure_end` yet, so this is how a club
> becomes a past club (§5).

### 7. First run: one setup form at `/new`

One form creates the save, its first club and its first season with a single
`createSave`:

- **Asks for:** manager name, save type (single club by default), game label
  (FM26 by default), club name, season label, and season start and end. The
  season fields default to an English-style season, and `tenure_start` defaults
  to the season start.
- **Doesn't ask for:** the league, the registration limits or the wage budget.
  They are set later in season settings.
- **After setup:** you land on the empty squad, with calls to action to import
  a squad or add a player.

> **Amended by ADR 0019 (2026-11-13):** the form also asks **"How will you
> start the squad?"** *Import from FM* (the default) creates no formation and
> goes straight to `/import`. *Build it by hand* shows a Formation field (the
> ten presets and *Custom…*). A preset is written in the same `createSave` and
> made active, and either choice lands on the depth chart.

> **Amended by ADR 0031 (2026-12-21):** the form also asks for a **save name**,
> prefilled from the manager name until it is edited.

Account users reach the same form through "New save".

### 8. Shell states and the boot order

> **Amended by ADR 0010 (2026-11-10):** after step 2 renders, a
> `pending-upload` record matching a valid session resumes the upload. Sign-out
> lands on a declined user's live local save rather than `empty`. The text below
> is the original.

> **Amended by ADR 0025 (2026-11-14):** while the restore runs (`restoring`), the
> menu's account section shows a neutral placeholder. An unreachable auth host
> is not an invalid session: with a local save nothing visible changes, and in
> `checking` the skeleton becomes "Can't reach your account" with Retry and
> Continue without an account, which keeps the hint. A read waiting over 1.5 s
> shows "Waking up the server".

> **Amended 2026-12-27, planning sc-53:** in step 3, if the signed-in user has
> unsent changes stashed in `pending-writes`, the save they belong to opens ahead
> of the one marked `is_active` (ADR 0025 §4). Step 2 is unchanged: a local save
> still opens first.

The shell has six states: `booting → blocked | checking | empty | ready |
outdated`.

1. **Open IndexedDB.** If it fails, go to `blocked`, a full-page screen
   (ADR 0003).
2. **If a local save exists**, use local mode, `loadSave`, then `ready`. No call
   is made to the API, **even when the signed-in hint is set**. A local save
   beside the hint is the upload ticket's case.
3. **If there's no local save and the hint is set**, go to `checking`, which
   renders the account layout with skeletons.
   - On a valid session: `listSaves`, then load the save marked `is_active`. If
     none is marked, take the save updated most recently and call
     `setActiveSave` on it. Then `ready`. With zero saves, go to `empty`.
   - On an invalid session: clear the hint, then local mode and `empty`.
4. **Otherwise**, use local mode and go to `empty` with no network call.

`empty` redirects to `/new`. `outdated` is a blocking overlay that can appear
from `ready` (ADR 0003).

### 9. Switching saves (account mode)

> **Amended by ADR 0031 (2026-12-21):** the load comes before the pointer:
> drain, `loadSave`, reassign `current`, `setActiveSave`, then `/`. A failed
> load leaves the old save open and active. The text below is the original.

The list of saves lives at `/saves`. A switch goes in this order:

1. Drain the old save's queue.
2. `setActiveSave(id)`.
3. `loadSave(id)`.
4. Reassign `current` and go to `/`.

If the queue can't drain, because the old save is `unavailable` and holding a
batch, **the switch is refused**: "Changes to <save> haven't been saved yet.
Retry or discard them". `setActiveSave` runs before the load, so another device
lands on the save chosen last. The active pointer is read **only at boot**: a
second tab doesn't follow a switch made in another tab.

### 10. Local mode: new or imported saves replace the one save

Local mode holds exactly one save, so "New save" and importing a JSON save both
replace it. A confirm step:

- names what will be lost
- offers **"Export it first"**
- points out that an account keeps both saves

Confirming deletes the local save and its snapshot, then runs `createSave`.

> **Amended by ADR 0031 (2026-12-21):** after an export, the confirm names the
> file it sent, asks the user to check their downloads, and offers **Export
> again**.

Rejected: refusing and requiring sign-up. That would put a paywall on starting
over.

### 11. Two tabs on one save: safe, but odd

Local and remote writes both check versions. IndexedDB never overlaps
`readwrite` transactions on one store, so two tabs' batches serialise. The
loser gets `conflict`, reloads, and says the change wasn't saved. The other tab
picks up the change when it next gets focus, through `isCurrent`. If one tab
replaces the local save, the other tab's next write gets `gone` and reloads.
**Data never gets corrupted, and v1 shows no warning and has no
`BroadcastChannel`.** ADR 0003 leaves room to add one inside `local.ts` later.

### 12. The shell header

> **Amended by ADR 0026 (2026-11-14):** a round account button sits after the
> menu, and follows `session.status`. Signed in, it goes to `/account`. Signed
> out, it opens a sign-up / sign-in panel.

> **Amended by ADR 0010 (2026-11-10):** a signed-in user whose live save is
> local has sign-out and **Upload** in the menu, in place of sign up and sign in.

Every screen route has a header with:

1. **A context line that always names the club and the active season**, for
   example "Club A · 2027/28". Screens with no season picker therefore visibly
   show the current season. A past-season marker on a screen sits beside the
   header and never replaces it. On a past club, the line includes the "You
   left…" banner.
2. **A club switcher, journeyman saves only.** Clubs are ordered by tenure
   start, the current club first, with "Take over a new club…" at the end. In a
   single-club save the club name is plain text, and take over is in the save
   menu, behind the confirm step from section 6.

   > **Amended 2026-11-19 (author, building client ticket 21):** "the current
   > club first" means clubs still in post (open `tenure_end`) come first, then
   > the rest by tenure start, newest first. The club being viewed shows as
   > picked in the list.
3. **The active club's season actions**: Advance Season, hidden for a past
   club, and when a snapshot exists the labelled "Undo Advance Season: Club A,
   2027/28" (ADR 0004).

   > **Amended 2026-12-14 (ADR 0004 §6):** the label names the season alone,
   > "Undo Advance Season: 2027/28"; the context line names the club.
4. **Screen navigation and a save/account menu.** The menu holds save
   settings, export and import, plus the list of saves and sign-out (account
   mode) or sign up and sign in (local mode).

The layout of each screen remains build work.

## Consequences

- **No route has a `load` function for save data.** A builder reaching for
  SvelteKit's usual data-loading pattern is going against this ADR.
- The API needs nothing beyond what ADR 0008 already gave it: CORS.
- Every write, including club switching and save type changes, goes through the
  one queue. There is no second write path for "navigation state".
- The save switch and the local replace flow both depend on the queue being
  empty, or deliberately discarded, before `current` is reassigned.
