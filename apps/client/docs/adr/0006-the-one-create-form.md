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

> *Amended 2026-11-17: see the amendment after The resulting Tab run for what the form also takes. Amended 2026-11-20: the sign entry's Position select gave way to the Positions grid; see the ticket 28 amendment. Amended 2026-12-27: the add entry has no search; see the FE 22 amendment.*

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

> *Amended 2026-11-17: the block is now an accordion section, its summary inside it, and the expiry is picked, not typed. See the amendment after The resulting Tab run.*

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

> *Amended 2026-11-17: Enter on a section header toggles it, and Enter on the expiry saves. See the amendment after The resulting Tab run.*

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
>
> *Amended 2026-12-27: Esc in the add entry closes the dialog and keeps no draft; see the FE 22 amendment.*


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

> *Amended 2026-12-27: the add entry opens on Name; see the FE 22 amendment.*

- After Enter on the Create row, focus lands on **Age**, because the name is
  already typed. Shift+Tab reaches Name.
- The sign entry also opens on Age, since the name comes from the target.

### The resulting Tab run

In the add entry with the block folded, Age → Nationality (+ its × once filled)
→ Current ability → Youth scale → Potential floor → Potential ceiling → *Contract &
registration* → Save. That is **8 stops**, measured in the prototype, plus
Name behind Shift+Tab.

> **Amended 2026-11-17 (client ticket 09).** These changes, made while
> building the add entry, replace the parts of §1, §2, §4 and the Tab run above
> that they contradict.
>
> - **Sections.** The form is an accordion of four sections, several open at
>   once: *Details* (name, age, nationality), *Ratings*, *Positions*, and
>   *Contract & registration*. All but the contract section start open; the
>   sign entry opens that one too. The contract section is what §2's
>   disclosure was, but its summary of the current choices is now a
>   subheading inside it, above the expiry, so a folded section shows only its
>   header. A refused save opens the section holding the first invalid field
>   before focusing it, as §6 did for the block.
> - **Fields.** Age and wage are number inputs, and wage is labelled *Wage*,
>   still stored per week. The expiry is picked with the DatePicker (ADR 0027
>   §1), not typed. In *Ratings*, Current ability, the potential floor and the
>   potential ceiling sit on one line. Opened with no name, the form lands on
>   Name (§7); a kept draft reopened with no name typed keeps its own.
> - **Enter.** Each section header is a button, so Enter on it folds or
>   unfolds that section, as §4 has Enter toggle the block's disclosure. Enter
>   on the expiry's button saves, as it does from the sliders and checkbox;
>   Space opens the calendar.
> - **The Tab run.** Each header is a Tab stop. On a fresh form with the
>   contract section folded, the run from Age is Age → Nationality → *Ratings*
>   → Current ability → Youth scale → Potential → *Positions* → the grid →
>   *Contract & registration* → Save: **10 stops**, with *Details* and Name
>   behind Shift+Tab. Filling it adds stops, as the original count did: a
>   picked nation's ×, and *+ Add a ceiling* once a potential is set.
> - **Two saves.** Save shares its row with *Save and add another player*,
>   the stop after it. *Save player*, and Enter from anywhere it saves, stores
>   the player and closes the dialog. *Save and add another player* stores the
>   player and opens a blank form in its place, on Name, with "<name> added."
>   above it.
> - **What the form takes.** Beside the prefill and `entry` (§1), the caller
>   passes the club's id and two callbacks: one that stores the player and
>   says which save was pressed, and one for Esc.

> **Amended 2026-11-17 (client ticket 10).** The form is also the player
> editor. These changes replace the parts of §1, §7 and the ticket 09
> amendment above that they contradict.
>
> - **A third entry, `edit`.** Its prefill is the stored player and their
>   positions, and it saves under that player's id, club and creation stamp
>   as one update. It opens every section, lands on Name, and has one
>   *Save changes* button in place of the two saves. Esc closes the editor
>   with nothing saved: there is no search to go back to, and §5's kept
>   draft is dropped when the modal closes anyway. A stored wage keeps the
>   period FM reported it in; a stored fixed potential opens with no
>   ceiling; a side-slot best position opens as its base (ADR 0015 §5).
>   Stored side slots open as their bases too, since the form's grid shows
>   only the 14 and an imported `DCR` would otherwise have no cell to see or
>   remove. Saving stores the bases, which read the same in FM's notation
>   (ADR 0015 §6).
> - **Every player field is in the form, in both entries.** *Positions* gains
>   *Best position* under the grid: the one select over the bases the set
>   covers, cleared when the set stops covering it (ADR 0015 §5). *Contract &
>   registration* gains a transfer value range after the wage; one end alone
>   is stored as both. A fifth section, *Status & notes*, folded in the add
>   and sign entries, holds best role, hierarchy, availability, its note and
>   notes. Playing time offers the goalkeeper's list when the best position
>   is `GK`, and a choice the new best position can't have is dropped.
> - **The Tab run** on a fresh add form is now **12 stops**: the ticket 09 run
>   with *Best position* after the grid and the *Status & notes* header after
>   *Contract & registration*.
> - **Delete is not the form's.** The editor dialog puts *Delete player…*
>   below the form, outside it, so no Enter reaches it. Its confirm opens on
>   Cancel and names every depth slot the player fills (`4-4-2 DCR #1`), or
>   says there are none. Confirming deletes those slots, pulls the players
>   ranked below them up a rank, and deletes the player, in one batch.

> **Amended 2026-11-20 (client ticket 28).** Building the sign entry, these
> changes replace the parts of §1 and the ticket 09 amendment above that they
> contradict.
>
> - **No Position select.** The *Positions* grid, in every entry since
>   ticket 09, holds the signed player's position. The sign entry lights the
>   target's base position in it where the group narrows to one (a
>   Centre-Back is `DC`), and otherwise leaves it empty, which the empty-set
>   refusal (ADR 0015 §3) already makes required. The sign entry therefore
>   has no field of its own: only the open contract section and the single
>   save below set it apart.
> - **The role prefills *Best role*** with the target's in-possession role.
> - **One save.** The sign entry has *Save player* alone. *Save and add
>   another player* opens a blank add form, and signing turns one target
>   into one player.
> - **Esc from `/transfers` keeps nothing.** Esc there closes the dialog and
>   returns to the row's *Sign…* (ADR 0023's amendment), and §5 drops a kept
>   draft when the modal closes, so a dirty draft is dropped. The squad
>   screen's picker stays open on Esc, so it keeps the draft for that target
>   until its dialog closes.
> - **`signed_at` is today's date** on the user's clock. A season has start and
>   end dates, but the save holds no current game date to stamp instead; a
>   signing date picked in the form is left for a later ticket.

> **Amended 2026-12-19 (Figma alignment FA 13).** The form takes the
> two-column layout of the Figma player dialogs. These changes replace the
> parts of §2, §3, §6, the Tab run and the amendments above that they
> contradict.
>
> - **No accordion.** Every field shows at once. The left column holds
>   *Player* (name, age, nationality), *Ratings*, *Positions* (the grid, then
>   best position, best role and playing time beside it) and *Status &
>   notes*. A panel on the right holds *Registration* (counts as foreign,
>   homegrown status, contract type, ownership) and *Contract* (expiry, wage,
>   transfer value). The contract section's summary line is gone; a strip at
>   the top sums the player up as typed instead: name, flag, age, positions
>   and both ratings.
> - **Youth scale is a switch**, not a checkbox. It is still one Tab stop
>   after Current ability, Space toggles it, and Enter on it saves. Current
>   ability's half-star hint moves under the switch, as Figma draws it, and
>   still shows only while the slider has focus.
> - **Validation.** A refused save lists every field's messages at the top,
>   each one a button that focuses its field, as well as showing them under
>   the fields; focus still moves to the first invalid field. A refusal that
>   owns no field shows by Save alone.
> - **The footer** holds Cancel, which does what Esc does, then the saves:
>   *Save and add another* (renamed) and *Save player*, or *Save changes* in
>   the edit entry, whose *Delete player…* now starts the footer. Enter still
>   saves as *Save player*; *Save and add another* is a plain button that asks
>   for another, so implicit submission never presses it. The footer stays at
>   the bottom of the dialog while the form scrolls.
> - **The Tab run** on a fresh add form goes down the left column, then the
>   right panel, then Cancel and the saves: 24 stops from Age to *Save
>   player*. The headers are no longer stops.

> **Amended 2026-12-19 (FE 02).** A new wage is no longer always per week.
> These changes replace the 2026-11-17 amendment's *labelled Wage, still
> stored per week*.
>
> - **The period** of a new player's wage, or a stored player's with none, is
>   the active season's wage budget period, else per week, as a target's
>   expected wage already is (ADR 0030 §2). A stored wage keeps the period FM
>   reported.
> - **The label** names the period, *Wage (p/w)* or *Wage (p/a)*, and the
>   hint under the field names the currency and the period, as Figma has it:
>   *In British pounds per week. Change the currency and wage period in
>   Settings.*

> **Amended 2026-12-20 (FE 03).** Best role is the one select (ADR 0005),
> no longer free text. It offers the in-possession roles of every position
> group the positions cover, keyed `<group>::<name>` with the group as each
> option's detail, as the depth chart's panel offers a position's roles. The
> player stores the key, so a name two groups share keeps the group picked; a
> bare name, such as a transfer target's role, is saved under the first
> covered group with that role. The import review compares and shows a best
> role by its name. A saved role none of them matches, such as an imported FM
> abbreviation, stays as an option of its own. With no positions the select is
> disabled and says to pick positions first, so it leaves a fresh add form's
> Tab run. With Best position hidden until the positions cover two bases
> (FE 01), that run is 22 stops.

> **Amended 2026-12-27 (FE 22).** The add entry has no search: *Add player*
> opens on the form itself. These changes replace the parts of §1, §5, §7 and
> the amendments above that they contradict, for the add entry in its own
> dialog only. The sign entry keeps its buy-list picker, and the depth chart's
> slot picker keeps its search and its Create row.
>
> - **No search (§1).** It listed the current squad, and someone being added
>   is not in it. The dialog is the blank form at its full width. The depth
>   chart's *Create a player…* opens the same form with its position picked.
> - **Esc closes and keeps no draft (§5).** A dirty draft was kept because Esc
>   went back to the search. With nowhere to go back to, Esc and Cancel close
>   the dialog and drop what was typed, as they do in the edit entry.
> - **Focus starts on Name (§7),** since no name comes with the prefill. The
>   Tab run is the same, with Name now its first stop.
> - ***Save and add another*** still opens a blank form on Name, with
>   "<name> added." above it, announced to screen readers.

> **Amended 2026-12-27 (FE 23, sc-45).** The caller also passes the club's
> squad. A name that matches one of its players, as the import matches names,
> shows a warning under Name saying who they are. It is not one of §6's
> refusals: the field stays valid, it is not in the list of what to fix, and
> every save still works, since two players can share a name. The `edit` entry
> passes no squad, so two stored namesakes don't warn.
>
> The depth chart's slot picker no longer has the Create row the FE 22 note
> says it keeps. ADR 0029 replaced the picker that offered it, so nothing
> opened the form from there.

## Consequences

- **The sign entry is not a fork.** It has no field of its own (amended for
  client ticket 28); what `entry` drives is which sections open and which
  saves are offered. Anything added to the form appears in every entry unless
  it is driven by `entry`, and fields should stay out of that list.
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
