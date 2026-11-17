# ADR 0006: The one create form

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/09-add-player-expand-in-place.md`
Prototype: branch `prototype/create-player-form` (`/prototype/create-player`,
`src/lib/prototype/create-player/`)
Builds on: ADR 0005 (the one select component)

## Context

The design note settles the add-player interaction: choosing the select's
Create row **expands the create form in place**, below the search, in the same
modal. The fields are name (prefilled from what was typed), age, nationality,
current ability, potential ability, then a collapsible block for contract
expiry, contract type, playing time, ownership and homegrown flags. The
position comes from the slot. The note requires **one continuous Tab run from
the first field to Save**, says **Enter saves**, and says **Esc returns to the
search**.

The same form has a **second entry point**, Sign a player, prefilled from a
buy-list target, and the note requires that "the keyboard behaviour is
identical in both".

The note's anti-goal (no common task that needs the mouse) makes the star
ratings the sharpest open question. Stars are a mouse-shaped control by
default. The other open points were how a collapsible block fits a single Tab
run, how "Enter saves" coexists with ADR 0005's "Enter picks", and what Esc
does to typed work.

A three-variant prototype was built and walked by keyboard. The author chose
from it: variant B's star entry with variant A's block.

## Decision

### 1. One component, two entry points

A single `CreatePlayerForm` serves both entries. The caller passes a **prefill**
and an **`entry`** (`'add'` or `'sign'`), and nothing else. The draft is held by
the caller so that Esc can keep it (§5).

`entry` changes exactly two things:

- **Sign adds a Position select.** It has no slot to take the position from.
  The select is prefilled from the target's role group where that narrows it
  to one slot code; otherwise it is left empty and is required. This is the
  form's **only** entry-dependent field.
- **Sign opens the block by default**, because completing the contract is the
  point of that flow (§2).

Every key behaves the same in both entries.

### 2. The collapsible block is a disclosure that Tab passes

The block is folded by default in the add entry. When folded it is **one Tab
stop**: a disclosure button (`aria-expanded`) labelled *Contract &
registration*, followed by a muted summary of the current values (`Full-time ·
Owned · Not homegrown`), so the defaults being accepted are visible. Enter or
Space opens it. Tab passes it and goes on to Save. Once open, its fields are in
the Tab run in order. The block does not re-fold on its own.

If a refused save points at a field inside a folded block, the block opens
before focus moves there (§6).

**Wage lives in the block, in both entries.** The note lists wage among the
details Sign a player completes but leaves it out of the add-player list; one
field list is kept for both entries. The block holds contract expiry (typed as
FM shows it, `31/5/2027`, stored `YYYY-MM-DD`), wage, contract type, playing
time, ownership and homegrown status. The four enums are the one select from
ADR 0005, and contract type, ownership and homegrown are `required`, so each is
a single Tab stop with no ×.

### 3. Stars are a slider

Current ability, potential floor and potential ceiling are each an **ARIA
`slider`** with a single Tab stop. The slider draws the stars as
ticket 03 settled (gold, grey and hollow, FM-faithful), followed by the
rating's short text form.

| Key | Effect |
|---|---|
| ← / ↓, → / ↑ | half a star down / up (from empty, → sets the minimum) |
| PageDown / PageUp | a whole star (from empty, PageUp sets 1) |
| Home / End | the minimum / 5 |
| a digit `0`–`5` | that whole number (`0` sets half a star) |
| that digit, then `5` or `.` within 800 ms | adds the half (`3` `5` → 3.5) |
| press and drag across the stars | the value follows the pointer, in half stars, until release |
| a click on a half star | sets the value there |

- `aria-valuetext` is ticket 03's text form (`3.5 FT`, `2–4.5`), and is
  `not set` when empty.
- **Amended 2026-11-16 (client ticket 06):** the minimum is half a star, so
  `0` and Home set 0.5 and a slider never stores 0. A stored 0 is already drawn
  and read as half a star (story 32), so a step from 0.5 to 0 would change
  nothing a reader sees; a stored 0 from elsewhere stays valid data. Empty sits
  half a star below the minimum, which is why PageUp from empty sets 1 and
  ← / PageDown from empty stay empty. **A set rating is not cleared from the
  slider**: ← stops at the minimum, and no key empties it. Abandoning the draft
  is the way back to an unset rating.
- **The half-star keystroke is taught on focus.** A muted line under the
  focused slider reads `← → half a star · 3 then 5 = 3.5`. It is hidden
  otherwise and is `aria-hidden`, because the valuetext already carries the
  result.
- **The scale is a single *Youth scale* checkbox** after the current-ability
  slider. It is unchecked by default, meaning first team. It is one Tab stop,
  and Space toggles it. A checkbox suits a two-value field whose default is
  the common case.
- **The mouse path is drag, not only click.** Pressing on the stars and
  dragging sets the value continuously in half-star steps, with the pointer
  captured until release. A plain click is a drag of length zero. The slider
  takes focus on press, so the keyboard picks up from the dragged value.
- **Potential is two sliders, floor then ceiling, and the ceiling moves with
  the floor.** While the potential is fixed (the ceiling is unset or equal to
  the floor), changing the floor changes the ceiling with it, so one slider
  sets a fixed potential. Once the ceiling has been set above the floor it
  stays put, unless the floor passes it, in which case it is pushed up. The
  ceiling's minimum is the floor.

### 4. Enter

- In an open select, Enter picks and never submits (ADR 0005, unchanged).
- **On a closed select, Enter does nothing.** Without this, picking with Enter
  and pressing Enter again would submit a half-filled player, and the prototype
  showed exactly that.
- **Everywhere else in the form Enter saves**: text fields, the star sliders,
  the *Youth scale* checkbox and Save itself. Sliders and the checkbox get it
  explicitly, since they have no implicit submission.
- Enter on the block's disclosure button toggles the block. It is a button.

### 5. Esc

> **Amended by ADR 0023 (2026-11-14):** the `sign` entry has a second caller,
> the **Sign…** action on a `/transfers` buy row. Esc goes back to where the
> flow started: the squad screen's picker, or that row's **Sign…** button. A
> target with no name (a position-only target) opens on Name, not Age (§7).


- In an open select, the first Esc closes the list and is stopped there (ADR
  0005, unchanged).
- Otherwise Esc **goes back** at once, with no dialog:
  - in the add entry, to the search field;
  - in the sign entry, **to the buy-list picker it came from**, which is that
    flow's search.
- **A dirty draft is kept.** "Dirty" means the draft differs from what the
  form opened with. A line under the search says it was kept, and choosing
  Create again restores it, with the name re-prefilled from the newly typed
  text. A clean form is simply closed. A kept draft is dropped when the modal
  closes or a save succeeds.

The rule is the same in both entries; only the destination of "back" differs.

### 6. Validation feedback

- Save runs the shared package's `validateRecord('player', …)`. Any client-side
  parse failure is built with the package's `rejection()`, so **one error
  shape** (ADR 0001) serves the form, the import review screen and the API.
- Messages are the package's wording, shown as they are, **inline under the
  field** that owns the rejection path.
- On a refused save, **focus moves to the first invalid field** in Tab order,
  after opening the block if that field is inside it. There is no summary box.

### 7. Focus on entry

- After Enter on the Create row, focus lands on **Age**, because the name is
  already typed. Shift+Tab reaches Name.
- The sign entry also opens on Age, since the name comes from the target.

### The resulting Tab run

In the add entry with the block folded, Age → Nationality (+ its × once filled)
→ Current ability → Youth scale → Potential floor → Potential ceiling → *Contract &
registration* → Save. That is **8 stops**, measured in the prototype, plus
Name behind Shift+Tab.

## Consequences

- **The sign entry is not a fork**, but it does have one extra field. Anything
  added to the form appears in both entries unless it is driven by `entry`, and
  the Position select should stay the only such field.
- **The slider's digit-then-5 timing (800 ms)** is a guess from the prototype,
  not a measurement. It is a constant, so tuning it does not reopen this ADR.
- **Nationality is not validated.** The package's `nationality` is ISO alpha-2,
  and FM's nations are not ISO. Ticket 18 (*The nation list: FM's nations, not
  ISO*) owns that, and the form takes whatever key that ticket settles on.
- **Playing time is unchecked text** in the package, and its option list was
  written from memory. The list must come from the playing-time reference data
  once it is captured.
- **Sign a player's picker** is the destination of Esc in that entry, and needs
  no more from this ADR: it lists the active season's unsigned buy-list
  targets, and choosing one opens this form with the target's name and role.
- What is out of this ADR: per-screen layout, and the Sign-a-player picker's
  own appearance.

## Alternatives considered

- **Block: Tab opens it** (prototype B). Its fields were always in the run;
  focus entering the block opened it, and leaving it untouched folded it again.
  It hid nothing, but cost about 6 more stops on every add (14 against 8).
- **Block: starts open** (prototype C). This made the add form visibly longer
  for fields most adds leave at their defaults.
- **Stars as number fields plus a scale control** (prototype A). The most explicit
  option, but three free-text numeric fields need parsing and a format hint.
- **Stars in the text form, `3.5 Y` and `2–4.5`** (prototype C). This had the
  fewest stops, and the typed text was the displayed text. The author preferred
  the slider's direct, FM-looking manipulation.
- **Enter saves everywhere.** This is the literal reading, but it makes a
  double-Enter after a pick into a submit.
- **Esc asks on a second press**, or **discards silently**. Both were rejected
  in favour of keeping the draft, which loses nothing and needs no dialog.
- **Errors in a summary box plus inline.** Too heavy for a form this short.
- **Sign's position derived from the role's group.** A group (Centre-Back) is
  not a slot code (DC, DCL, DCR).
- **The scale as a First team / Youth radio pair**, which the prototype
  showed first. The author preferred a single *Youth scale* checkbox.
