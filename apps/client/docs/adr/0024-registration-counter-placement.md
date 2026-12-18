# ADR 0024 — Where the registration counter renders: beside the rules, a row on every screen, tags on every player

Status: Accepted
Date: 2026-11-14
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/37-registration-counter-placement.md`
Prototype: branch `prototype/registration-counter`, route
`/prototype/registration?variant=C`
Related: ADR 0005 (the one select), ADR 0006 (the one create form), ADR 0009
(routes name screens, the screen-local season picker, the shell header),
ADR 0021 (the registration counter's rules and `registration()`)

## Context

ADR 0021 fixed what the counter measures and gave it a pure
`registration(players, season)` whose result the UI only renders. It left
open where that result renders. No route in ADR 0009 names a registration view,
and the season's limits and toggles are edited somewhere too.

The prototype tried three placements over one fake club whose foreign limit is a
maybe (3 known and 2 unknown against a limit of 4), with six exempt players and
one counted because their age is unknown:

- **A:** a section atop `/squad`, with exemptions as a squad-table column and the
  rules in settings.
- **B:** a header badge on every screen, opening one panel that holds everything.
- **C:** live counts beside the rules in season settings, with tags on every
  player elsewhere.

The author chose C and asked for the counts to be visible everywhere too.

## Decision

### 1. The counter lives beside the rules, in season settings

> **Amended 2026-12-18 (Figma alignment, ticket FA06):** the limits, toggles
> and both lists move out of season settings in `/settings` to their own
> **Registration** screen at `/registration`, with its own screen-local season
> picker and a nav item between Squad and Statistics. Season settings keep the
> league and the wage budget. A limit with unknowns now reads
> `3 counted, 2 unknown · maybe`, marker first, as Figma's Status Pill writes
> it. The rest of this section holds on the new screen.

The season settings screen in `/settings` is the counter's home. It is where
the league, limits and toggles are edited, so editing a rule shows its effect
at once.

- **Each limit shows its live count and status beside its input**, for example
  `3 + 2? counted · maybe`. A minimum reads `qualify` instead of `counted`.
- **Each toggle says who it exempts**, by name, for example "exempts 3: Liam
  Croft, Callum Shaw, Theo Blake". A toggle that is on reads "counted".
- **Two lists sit beside the form:**
  - *Registered*, with an inline Yes/No/Unknown select for each player whose
    `counts_as_foreign` is unknown, and an `age?` tag for each player counted
    because their age is unknown.
  - *Exempt*, with each player's reasons in full, comma-separated.
- **Past seasons**, reached through ADR 0009's screen-local picker, show their
  limits and toggles with no counts, as ADR 0021 §3 requires.

### 2. A registration row on every screen

> **Amended by ADR 0029 (2026-11-20):** the row is no longer one link. Each
> box is a plain group with its own accessible name, and a **Season settings**
> link at the row's end is its single Tab stop.

Every screen route shows a **registration row directly under the shell header**
(ADR 0009 §12). It is a row of its own, not part of the header line, so it never
competes with the nav.

- **It is one box per limit that has a value, always.** Each box shows the short
  name over the count, for example *Foreign* over `3+2?/4 ?`. The boxes are
  Squad, Foreign, HG club, HG nation, Loan in and Loan out. A limit set to
  `null` has no box, but the Squad box always shows, as `21` when it has no
  limit. The boxes wrap onto a second line rather than scroll.
- **Three markers, in text:** `✓` passes, including exactly at a maximum
  (`at`), `?` is a maybe, and `✕` is broken (`over` or `under`). The `+2?` in
  a count shows the unknowns even when the limit still passes. A maybe box has
  a dashed border and a broken one is red, but colour is never the only
  channel.
- **The whole row is one control**, a single Tab stop that opens season
  settings on the active season. Its accessible name reads every box.
- **There is no row when the active club has no active season**, because there
  is nothing to measure. A past club shows its row like any other, because past
  clubs stay editable (ADR 0009 §5).

### 3. Every player carries their registration tags

A player's registration is shown **wherever the player is listed**: the squad
list and the depth chart. The tags are short text, and each has its full
meaning as its accessible name and tooltip:

| Tag                          | Meaning                                       |
| ---------------------------- | --------------------------------------------- |
| `U21` `U18` `Yth` `Am` `Out` | exempt, joined with `·` when there are several |
| `F`                          | registered and counts as foreign              |
| `F?`                         | registered, and foreign status is unknown     |
| `age?`                       | counted because the age is unknown            |

`F` isn't shown on an exempt player, because an exempt player takes no foreign
place.

### 4. A maybe is answered where the player is

- **On `/squad`, an unknown foreign status is answered in place.** The `F?` tag
  is replaced by the one select (ADR 0005) with *Yes / No / Unknown*. Once it is
  answered, the select gives way to `F` or nothing, and later changes go through
  the player's edit form (ADR 0006).
- **The Registration screen's Registered list** offers the same select.
- **The depth chart stays read-only.** Its `F?` tag is information only, so
  the chart keeps its one Tab stop (ADR 0007).
- **An unknown age is fixed in the player's edit form.** It is never edited
  inline, because age is not a registration field.

### Rejected

- **A, a section of `/squad`.** It hides the counter on every other screen, and
  it separates the counts from the rules that produce them.
- **B, a header badge opening a panel.** It holds everything, but behind a click,
  and it shows exemptions nowhere a player appears.
- **Only the squad count plus problem limits in the header.** The author wants
  every set limit in view. This was also the first version of C.
- **The counts inside the header line.** With every limit shown, it wrapped to
  two lines at laptop widths.
- **The row as one line of text.** The author asked for a box per count, which
  reads at a glance.
- **A control per box.** That adds up to six Tab stops on every screen, and every
  box goes to the same place.
- **A separate marker for `at`.** It is within the rules, and the count already
  shows that the limit is full.

## Consequences

- The shell gains the registration row, which reads the `registration` derived
  on `activeSave` (ADR 0021 §3). No new state is introduced.
- The squad list and the depth chart each render the tags from the same result,
  through one small component.
- `/registration` holds the limits, toggles and the live counter, and
  `/settings` has a season section with the league and wage budget (amended
  2026-12-18, FA06). ADR 0009 named only the route.
- Advance Season's prompt for the new season's league and limits (design note,
  *Registration counter*) is unchanged. The row measures the new season as soon
  as it is active.
- Per-screen layout stays build work. This ADR fixes placement and interaction,
  not arrangement.
