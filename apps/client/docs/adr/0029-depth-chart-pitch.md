# ADR 0029 — The depth chart is a pitch of position cards, and depth is edited in the position panel

Status: Accepted
Date: 2026-11-20
Deciders: author + Claude Code session (grilling over the depth chart redesign handoff)
Source: `$FM_VAULT/Design Sessions/depth-chart-handoff.md`, canvas
"FM Squad — Depth chart redesign"
Supersedes: ADR 0007 §1 (the grid as the keyboard path) and §2's drop targets
Amends: ADR 0024 §2 (the registration row's control)
Related: ADR 0005 (the one select), ADR 0012 (depth risk), ADR 0019 (formations
always have eleven positions; the "+" tab moves the active pointer)

## Context

ADR 0007 made the depth chart an ARIA `grid` with positions as rows and ranks as
columns, and left room for a field view "as long as ↑/↓ and ←/→ still mean
position and rank". The redesign draws the chart as a pitch. Each card on it
shows only the first choice, and a 4-column pitch moves the arrow keys in
space, so the condition can't be met. Ranks move to a panel below the pitch.

## Decision

### 1. The pitch is the chart, and each card is a formation position

- A **PositionCard** is one formation position. It is never a depth slot,
  which stays the glossary's *(formation position, rank)*. The card shows the
  first choice, their flag and tags, and their CA and PA. It shows no #2.
- The pitch is **one Tab stop** with a roving tabindex. Arrows move between
  cards by where they sit on the pitch. Enter or a click **selects** the card
  (`aria-pressed`). Delete and Backspace do nothing on a card, so the pitch has
  no destructive key.
- ADR 0007's direct keys (Enter opening *Who plays DC #2?*, Alt+←/→, Delete) are
  gone. Their operations are reached through the position panel (§3).
- **Dropping a player onto a PositionCard places them at #1**, with ADR 0007 §3's
  insert semantics: everyone moves down one, and whoever falls off the bottom
  stays in the squad. ADR 0007 §3's other rank rules are unchanged.

### 2. The selected position

- It is kept on the screen only: not stored, not in the URL, and unrelated to
  the active formation pointer.
- There is always one selected. When the screen opens or a tab is opened, the
  selection goes to the first finding's position (ADR 0012 §7's order). With no
  findings, it goes to the first position in `sort_order`. Opening another tab
  resets it, because positions belong to their formation.
- Clicking a depth-risk finding selects its position, moves focus to that
  PositionCard, which becomes the roving tab stop, and scrolls it into view.
- **The pitch always shows.** Every formation has eleven positions (ADR 0019),
  so an empty squad draws eleven cards, each saying "Nobody assigned". A club
  with no formation draws a bare pitch with ADR 0019 §6's "Pick a shape" over
  it, and has no selection or panel.

### 3. The position panel holds the ranks

Amended 2026-11-25 to follow the Screens canvas's depth chart. The panel stacks
Roles, Depth and the add list, and its header reads the position's findings.
*Amended 2026-12-19 (FA 18)* to Figma's copy: the header names the slot,
`DL · Left back`; the ranks are *Backup*; the depth controls are **− Rank** and
**+ Rank**, beside `Configured 2 deep`; and on a phone **Back to the pitch**
returns focus to the position's card.

- **One card per configured rank.** #1 is *First choice*, the rest *Backup*.
  A filled rank shows the player, their flag, up to two tags, CA and PA, and
  **Move up**, **Move down** and **Remove**. An empty rank is a dashed card
  that says *Nobody assigned*.
- **Remove takes that player out.** The players below move up, the depth is
  unchanged, and the player stays in the squad.
- **− Rank** lowers the depth, and only while the last rank is empty, so it
  never pushes anyone off. **+ Rank** raises it and is disabled at
  `MAX_DEPTH`. Beside Depth the panel reads the configured depth,
  `Configured 2 deep`. This replaces + Add #N and Remove #N.
- **Add as #N**, in *Also natural at <slot>*, fills the first empty rank. While
  every rank is filled it is not offered, and the list says to remove a player
  or add a rank. **Show the whole squad** lists everyone not already there,
  natural players first, the rest marked *not natural here*.
- **Create a player…** beside the add list (*amended 2026-12-20, FE 07*) opens
  the add-player form with the position's slot code. Saving creates the player
  and places them at the first empty rank in one batch. While every rank is
  filled, as after *Save and add another*, the new player only joins the
  squad: it never adds a rank.
- After each of these, focus moves to the control that carries on from it, so
  a keyboard user is never dropped on the page.

### 4. Depth risk on the pitch

ADR 0012's rules are unchanged. The canvas's example severities were sample copy.

- A card's **DepthBadge shows the worst severity**: `0` for critical, `!` for
  a warning, `i` for a note, and the depth count when there are no findings.
  Its accessible name and title read every finding at that position, worst
  first.
- The depth count is **available cover**, not filled ranks. So a critical badge
  always reads `0`.
- The Depth risk banner has **one row per finding**, and its description counts
  findings, not positions. *Amended 2026-12-17 (FA 19):* it sits below the
  pitch, as in Figma. Its description counts findings by severity, then the
  positions with no risk (`1 critical · 3 warnings · 1 note. 5 positions have
  no risk.`). An empty squad shows the card with one line instead of an Alert.

### 5. Formation tabs activate manually

Opening a tab moves the active formation pointer, which is a stored write
(ADR 0019 §7). So arrows only move focus along the tabs, and Enter, Space or a
click opens one. The `+` tab is last in the arrow order.

*Amended 2026-12-19 (FA 17):* the `+` tab reads **+ Add formation…**, and the
open tab's Rename…, Change shape… and More ▾ (move left, move right, delete)
sit right of the tabs. A pitch toolbar follows: **Pitch | Not in this
formation · N** tabs, the second holding the squad list, a status line
(`4-4-2 · 10 of 11 covered · 1 critical · 3 warnings`), and a **Names / Ability
/ Age** toggle for what the cards show under the name. An empty squad gets the
status line only (`4-4-2 · 11 positions · none filled`).

### 6. The registration row's only control is a link (amends ADR 0024 §2)

The row is no longer one `<a>`. Each limit is a plain group with its own
accessible name, and doesn't respond to clicks. A **Season settings** link,
styled as a ghost button with no ellipsis because it opens no dialog, is the
row's single Tab stop.

*Amended 2026-12-18 (FA 07):* the link shows on Squad only, as **Review
registration**, going to `/registration`. On every other screen the row has
no control, and so no Tab stop.

## Rejected

- **Keeping ADR 0007's grid beside the pitch.** It makes two charts to keep in
  step, and the pitch would be a picture again.
- **Ranks on the pitch** (a #2 under each first choice). The cards can't fit
  it at eleven positions, and the panel already has the ranks.
- **Dropping onto a card appends at the end.** On a pitch, dropping a player
  onto a position reads as "put him in".
- **A number on the warning badge (`!3`).** Next to the no-issue badge's depth
  count, it reads as depth.
- **Automatic tab activation.** It writes the active pointer on every arrow
  press.
- **The whole registration row as one link.** A row of status cards that
  navigates when clicked is surprising, and it forced one 60-word link name.

## Open

- Whether the squad list beside the pitch keeps ADR 0007 §4's **In the chart**
  group. The canvas shows only **Not in this formation**, which leaves players
  at #2 and below with no player-side way in. Deferred to a later pass over
  that page. *FA 17 (2026-12-19):* the list moved onto its own tab and keeps
  both groups.

## Consequences

- `DepthChart.svelte`'s grid and its keyboard handling are replaced, and
  `FormationField.svelte` stops being `aria-hidden`. Drag's drop targets (ADR
  0007 §2) become the PositionCards and the squad list. *FA 17:* the
  PositionCards only, once the list moved onto its own tab.
- `PositionSettings.svelte`'s depth control folds into the Depth column.
- The design system gains PositionCard, SlotChip, DepthBadge, a wrapping
  Button, Tabs, Tag, RegistrationRow and ShellHeader as the handoff describes,
  with this ADR's corrections. A 16px star size comes with them.
