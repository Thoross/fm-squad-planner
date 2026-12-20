# ADR 0007: Assigning a player to a depth slot

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/10-depth-slot-assignment.md`
Prototype: branch `prototype/depth-slot-assignment` (`/prototype/depth-chart`,
`src/lib/prototype/depth-chart/`)
Builds on: ADR 0005 (the one select component), ADR 0006 (the one create form)

## Context

Assigning a player to a depth slot is the app's primary interaction. The design
note specifies drag-and-drop between slots and leaves the implementation to the
builder. Its anti-goals also rule out *any screen where the only way to complete
a common task is the mouse*. So the keyboard path is load-bearing, not an
accessibility retrofit.

Rules the note and glossary fix, which this ADR does not revisit:

- A depth slot is a **(formation position, rank)** coordinate, and rank 1 is
  first choice.
- A player may hold slots at **several positions** in one formation, but
  **never twice within one position**.
- **Removal is not deletion.** Taking a player out of a slot leaves them in the
  squad as unassigned. The note's first anti-goal is a player record destroyed
  as a side effect of a formation edit.

The prototype built three keyboard models over one in-memory chart:

- **A**: every slot is a select.
- **B**: pick up, carry and put down on a grid.
- **C**: Enter or a click opens the one select, from either the slot or the
  player.

Four policies were live toggles. The author chose **C**. A first cut showed
ratings, policies and a screen-reader log all at once, and the author found it
too cluttered to use. The stripped cut (chart and squad only) is what the
author judged.

## Decision

### 1. The keyboard path is the one select, opened from either side

> **Superseded by ADR 0029 (2026-11-20):** the chart is a pitch of position
> cards, one Tab stop where arrows move by where a card sits and Enter selects
> it. Ranks are edited in the position panel's Selects. The grid and its
> direct keys are gone. The squad list's keys are unchanged.

The depth chart is **one Tab stop**: an ARIA `grid` with positions as rows and
ranks as columns, using a roving tabindex. The squad list is a **second Tab
stop**: a `listbox`, also roving. Inside the grid:

| Key                 | Does                                                      |
| ------------------- | --------------------------------------------------------- |
| ↑ / ↓               | previous / next position                                  |
| ← / →, Home / End   | previous / next rank                                      |
| Enter (or click)    | opens **"Who plays DC #2?"**: the one select over players |
| Alt+← / Alt+→       | moves this player one rank up / down within the position  |
| Delete / Backspace  | takes the player out of the slot (never deletes them)     |

In the squad list, **Enter (or click) on a player opens "Place <name> at…"**.
This is the one select over every slot in the active formation, with natural
positions first and each option saying what choosing it would do.

Both pickers are ADR 0005's select inside a modal that opens with its list
already open. The player picker carries the **Create** row, which opens ADR
0006's form in place. **Esc on the closed select closes the modal, and focus
returns to the slot or squad row that opened it.** This meets ticket 09's
constraint.

Picker options are **ranked, never filtered**. FM lets anyone play anywhere,
so the order is: natural and unassigned, natural and elsewhere, then everyone
else. Out-of-position players are marked *out of position*. Each option's
detail text names where the player already sits.

Variant A was rejected because a select per slot, plus ADR 0005's tabbable ×,
costs 58 Tab stops on a 4-2-3-1. Variant B was rejected because a carry is a
mode the user has to learn, and the drop target is only known once its preview
is read out.

### 2. Drag-and-drop is hand-rolled pointer events, and only a convenience

> **Amended by ADR 0029 (2026-11-20):** the drop targets are the position
> cards, where a drop places the player at #1, and the squad list. The
> mechanics below are unchanged.
>
> **Amended 2026-12-19 (FA 17):** the squad list moved onto the pitch
> toolbar's own tab, so it is never on screen with the pitch. Drag sources and
> drop targets are now the position cards only: a squad row is no drag source,
> and the list is no drop target. Taking a player out is the panel's Remove.

The keyboard path does not mirror drags. It is a different, shorter route to
the same operations, so **drag has no keyboard mode of its own**. That removes
the main reason to adopt a library: a library's keyboard drag mode would be a
second keyboard model competing with §1. Native HTML5 drag events were rejected
for the same reason. They also give poor control of the drag image, and every
target has to cancel `dragover`.

Drag is **pointer events** (mouse, pen and touch from one codepath), with a
5px threshold before a drag starts. The drop target is found by hit-testing
`[data-drop]` under the pointer, and the click that follows a real drag is
swallowed. **A pointer-down on anything that owns its own gesture never starts
a drag**: inputs, buttons, and `[role="slider"]`, which covers ADR 0006's star
sliders.

Drag sources are filled slots and squad rows. Drop targets are slots, plus the
squad list, where a drop means *take them out of that slot*. Filled slots and
squad rows show a grab cursor and a grip on hover. The floating drag label says
what the drop will do, for example *Bukayo Saka — drop inserts before Kai
Havertz*. The label uses the same wording as the announcement in §5.

### 3. Rank rules (the author's answers)

- **Ranks have no gaps.** A position's filled slots always run from rank 1 with
  nothing missing.
  - **Placing on a filled slot inserts.** The occupant and everyone below move
    down one. If the position is full, the last player **falls off the bottom
    of that position**. They stay in the squad, and the announcement names
    them.
  - **Taking a player out closes the gap.** Everyone below moves up one.
- **Dragging a slotted player to a different position copies them.** The old
  slot is kept and the new one added. Multi-position cover is how squads work,
  and the note counts such a player once toward squad size.
- **Dragging within a position reorders it**, with the same insert semantics.
  Reordering within a position and moving between positions are the same
  gesture; only the outcome differs.
- **The duplicate rule cannot be broken, and is never refused.** Placing a
  player into a position they already hold, from the squad, a picker or
  another position, **reorders them within that position** to the chosen rank.
  The announcement says so: *"Saka was already in AMR, so this reorders
  them."* There is no error state for it.

### 4. Unassigned players live in the squad list, grouped first

> **Amended 2026-12-19 (FA 17):** the list sits on the pitch toolbar's
> **Not in this formation · N** tab rather than beside the chart, and keeps both
> groups. It is no longer a drop target (§2).

Beside the chart, the squad list has two groups: **"Not in this formation"**,
then **"In the chart"**. "Unassigned" is per formation, because a player can be
in one formation's chart and not another's. Each row's accessible name includes
where they sit (`Jakub Kiwior, DCL #2`, or `unassigned`). The list is the
keyboard's way in from the player side (§1) and the drop target for taking a
player out (§2).

**The chart has no delete control anywhere, and so none can be reached.** The
only way to delete a player is the deliberate act elsewhere that the note
specifies. Nothing on the chart, including Delete, a drop on the squad, falling
off the bottom, or replacing someone, does more than change slots.

### 5. Announcements

There is one polite live region per page. Every operation produces **one
sentence that says what happened to everyone it moved**:

- *"Gabriel Jesus placed at STC #1. Kai Havertz and below moved down one."*
- *"… Ethan Nwaneri fell off the bottom of AMC — still in the squad."*
- *"Jakub Kiwior taken out of DCL #2. Now unassigned — still in the squad."*
- *"Bukayo Saka now AMR #2, Ethan Nwaneri #1."* (Alt+arrow)

Grid cells carry an accessible name of the form `AMC #2, Kai Havertz, 4 first
team[, out of position]`, or `AMC #2, empty`. Pickers announce through ADR
0005's own live region.

## Consequences

- **The no-gaps rule is a data invariant, not only an interaction rule.** It
  belongs with the shared package's Group B validators (ADR 0001): within one
  formation position, the filled ranks are exactly 1..n. Import and the API
  then refuse a gapped chart rather than render one. The glossary's *Depth
  slot* entry is amended to say so.
- **Configurable depth meets falling off the bottom.** Lowering a position's
  configured depth when its last rank is filled needs the same rule: the
  player leaves that position and stays in the squad. How depth is configured
  is per-screen layout and out of this ADR's scope; the rule is not.
- The chart is one Tab stop, so per-screen layout stays free. Rows-as-positions
  is the prototype's arrangement, not a decision. A formation field view can
  keep the same keyboard model as long as ↑/↓ and ←/→ still mean position and
  rank.
- The prototype's `Chart.place / remove / nudge` are a sketch of the
  operations, not of the storage batch. Each user action is still one batch
  (ADR 0002).
