# ADR 0016 — The import review is a list and a detail pane; exceptions resolve by comparison, and a reload's changes block until checked

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/23-import-review-screen.md`
Prototype: branch `prototype/import-review` (`/prototype/import-review`,
`src/lib/prototype/import-review/`)
Related: ADR 0001 (validation is the shared package's), ADR 0005 (the one
select), ADR 0006 (the one create form and its star sliders), ADR 0014 (the
import pipeline, its proposal and its commit), ADR 0015 (the positions grid);
server ADR 0008 (the review screen's four groups and its CA/PA statement)

## Context

Server ADR 0008 fixed what the review screen shows, and ADR 0014 fixed the
proposal it renders: one decision per row (`included`, `target`, `edits`), a
proposal derived from the parsed file, the decisions and the active save, and a
commit that waits on one batch. ADR 0014 left the screen's **interaction** to
this ticket, and listed the controls it inherits: the Starting XI marking, the
inferred formation's name and activation, the placement list, the
possible-match hint, the unchanged rows, and the locked waiting state.

The prototype ran three structurally different screens over one fake save and a
23-row file that held every case: an ambiguous name, two rows matching one
player, a near-miss name, three rejected rows, a lowered CA, a youth-to-first-team
scale flip and an inferred 4-2-3-1. A switch in the prototype simulated a
conflict on commit (another device edits one player, deletes another and adds a
third).

- **A — one grouped table, rows expand in place.** Rejected. The groups move
  rows between sections as they're fixed, so a row jumps away from the cursor,
  and an expanded row pushes the rest of the table off screen.
- **B — a list and a detail pane.** Chosen by the author.
- **C — a "needs you" queue, then a summary.** Rejected. It is good at the first
  pass and poor at the second: changing anything means leaving the summary for a
  card, and the queue has to guess which warnings count as needing you.

Walking B with the author also settled how each exception is resolved, how a
reload is acknowledged, and three changes to the create form's star sliders
(§7).

## Decision

### 1. A list of the file's rows beside a detail pane

The list shows **every row of the file, in file order**. Rows don't move when
their group changes, so fixing a row never moves it away from the cursor. Each
list row shows its tick, the name and a badge for where it stands: `update · 2`,
`unchanged`, `add`, `add · could be same`, `2 in squad`, `same player twice`,
`player deleted`, `won't import`, `not imported`, and `check` while it carries a
reload mark (§6). A row that needs a decision has its badge prefixed with `!`.

The list is **one Tab stop**: an ARIA `listbox` with `aria-activedescendant`,
the same single-stop model as the depth chart (ADR 0007) and the positions grid
(ADR 0015).

| Key | Effect |
|---|---|
| ↑ ↓, Home, End | move the active row; the detail pane follows |
| Space | tick or untick the active row |
| Enter or → | move focus into the detail pane |
| `!` | jump to the next row that needs a decision, wrapping |
| Esc (in the detail pane) | return focus to the list, unless a popup took it first |

The detail pane holds the active row in full, top to bottom: the reload box
(§6), the *Import this row* tick, what's wrong with the row, the comparison
(§2), *Imports as* (§3), the diff (§5), then the row's fields (§4).

The header keeps ADR 0014's four groups as counts. The Starting XI summary, the
placement list and the commit bar sit under both panes, as ADR 0014 described.

**This amends ADR 0014 §4's fold.** Unchanged matches are not collapsed into
"12 players unchanged". In a list in file order they keep their place with an
`unchanged` badge, and the header counts them.

### 2. Exceptions are resolved by comparing against the squad

The list shows the **file**, but every exception is about the **squad**. "Two
Josh Nichols" makes no sense against a list with one Josh Nichols in it. So each
exception shows a **comparison table**: the file row and the squad players it
could be, with name, age, nation, positions (FM notation), CA and potential.
Values that match are bold.

| Exception | The table | The answers |
|---|---|---|
| `several` | the file row, then each candidate | **This one** on each candidate |
| `collision` | the squad player, then each file row that matches them | **Use this row** (unticks the others), **Add as new** on each |
| possible match (ADR 0014 §5) | the file row, then the near-miss player | **Same player — update them**; **No — a different player, add them** |
| `target_gone` | the file row, the deleted choice struck through, then any squad player still sharing the name | **This one**; **No — a different player, add them**; **Keep them deleted — don't import this row** |

**Until the row is resolved there is no target select.** *Imports as* reads
*Undecided — choose in the comparison*. The comparison is the only way to answer,
so it can't be bypassed with a select that hides why the row is ambiguous.

*Keep them deleted* unticks the row: the deletion made elsewhere stands. When no
squad player shares the name, the `target_gone` table is replaced by *Add them as
a new player* and *Keep them deleted*.

### 3. A resolved row shows its target by name, with Change

Once a row resolves to one player, *Imports as* shows **that player's name**
and how it got there ("matched by name" or "your choice"), with a **Change**
button. An add shows "New player" ("no match in your squad" or "your choice").

Change swaps in **the one select** (ADR 0005), focused and open. Its options
are "Match by name", every squad player (candidates first, and noting a player
another row already updates), and "Add as a new player". Picking applies and
collapses back, and so do Esc and leaving the select. Collapsing returns focus
to Change.

**"Don't import" is the tick, and only the tick.** It is not a row in the
select. ADR 0014's untick, available in every group, is the one way to leave a
row out.

### 4. A rejected row is fixed in the detail pane

The row's fields are the create form's (ADR 0006), with the package's message
**inline under the field** that owns the rejection. They are **age, nation,
positions, current ability with *Youth scale*, potential, and the Starting XI
slot**. **There is no name field**: a name is how a row is matched, and
re-matching is what *Imports as* and the comparison are for.

Positions use **the full-size pitch grid** (ADR 0015). The detail pane has room
for it, and the list has no picker, so **ADR 0015 §2's compact grid in a
fixed-width review column no longer applies** to this screen. The empty-set rule
(ADR 0015 §3) is unchanged.

Every field change is an **edit** over the raw row (ADR 0014 §3). The row
re-validates and re-matches on each change, and a row that passes leaves
"won't be imported" for whatever group it now belongs to. Its list row keeps its
place.

### 5. A diff names what changes, flags a drop, and can be put back

An update's diff lists **only the changed fields**, each as `old → new`, with
the old value struck through:

- **A lower value** (CA on the same scale, or either end of potential) is
  marked **▼ lower than now**.
- **A scale flip** (ADR 0014 §9) reads **different scale — not comparable**.
- **Each line has *Keep <old value>*.** It writes the stored value back as an
  edit, so the field drops out of the diff. For CA it restores stars and scale
  together, and for potential both ends.

### 6. A conflict's reload is acknowledged row by row, and blocks until it is

ADR 0014 §8 reloads on `conflict`, recomputes, keeps the decisions and shows a
banner naming what changed elsewhere. This ADR adds how the user deals with it:

- **Every row whose proposal changed is marked ↻** in the list, with `check` in
  its badge.
- **Its detail pane opens with a reload box**: *Before:* what the row did before
  the reload, and *Now:* what it does after (`adds a new player` → `matches
  Eberechi Eze, no changes`), then **Mark as checked**.
- **A ↻ row whose reload left it ambiguous** (a `target_gone`) says *Still needs
  a decision* instead of offering Mark as checked, because checking it would
  leave nobody chosen. It is resolved through the comparison (§2).
- **Choosing a target or unticking a ↻ row checks it too**, since either is a
  decision about the row.
- **Unchecked ↻ rows block Import**, as ambiguous rows do. The commit bar names
  both: "1 ambiguous row to resolve and 2 rows changed by the reload to check
  before you can import."
- `!` visits ↻ rows along with the other rows that need a decision. The banner
  counts down to "Every changed row has been checked. Import again when ready."

### 7. Ratings in the detail pane, and three amendments to the create form's sliders

**Current ability and potential sit side by side as one block**, which wraps as
a unit and never splits.

These change ADR 0006 §3 for every slider, in the create form as well as here:

1. **No text beside the stars.** The slider's `aria-valuetext` still carries
   ticket 03's text form (`3.5 FT`, `2–4.5`). Text forms stay where text is the
   medium: the diff, the comparison table and the summaries. **Amended
   2026-11-16 (client ticket 06):** each potential slider reads only its own
   end, so *Potential floor* reads `2` and *Potential ceiling* reads `4.5`, while
   both still draw the whole range. A screen-reader user hears what each key
   changed, and the two sliders no longer sound alike.
2. **The potential ceiling shows only when it differs from the floor.** A fixed
   potential is one slider labelled *Potential*, with **+ Add a ceiling**. That
   opens the ceiling half a star above the floor and focuses it. With a range,
   the sliders are *Potential floor* and *Potential ceiling*, and a **×** beside
   the ceiling makes the potential fixed again. ADR 0006's "the ceiling moves
   with the floor" is unchanged. **Amended 2026-11-16 (client ticket 06):**
   - The range stays open while focus is inside the field, and collapses to
     *Potential* only once focus leaves with the ceiling level with the floor.
     A slider in use is never swapped out from under the keyboard or pointer.
   - **+ Add a ceiling** is hidden at a 5-star floor, since no ceiling can sit
     above it. **×** there sends focus to the *Potential* slider instead.
3. **Headroom and an empty star must be told apart.** The grey that fills
   potential headroom and the outline of an empty star must contrast in both
   themes. In the prototype's dark theme they were one colour, and a 3.5–4.5
   range read as a plain 3.5.

### 8. Current ability may not exceed potential

**New validation rule.** A row is rejected when its **current ability is above
the top of its potential** (the ceiling, or the fixed value). The message is
*Current ability can't be higher than potential*, followed by the two values.

**It applies only on the first-team scale.** A youth star is rated against
youth players, and potential sits outside the scale (ADR 0014 §9), so a youth
CA and a potential can't be compared.

Validation is the shared package's (ADR 0001), so **the rule ships in the
package** and holds in the create form and at the API as well as here. Its
release is a client ticket (see Consequences).

### 9. The CA/PA statement: once per import, dismissable

Server ADR 0008's statement that ratings from any import can't be trusted
appears **once, at the top of the review**, not as a mark on every rating. It
has a **×**. **Dismissing it lasts for this review only**, and the next import
shows it again.

### 10. Inherited from ADR 0014, unchanged

The Starting XI summary and its warnings, the inferred formation's editable name
and *Make this the active formation* checkbox, the placement list in ADR 0007's
wording, and the out-of-position note all sit under the two panes, as
prototyped. So do the commit that locks the review while it waits, the result
notice, and the review surviving every failure. Leaving `/import` with an
uncommitted review still asks to confirm.

> **Amended 2026-12-19 (Figma alignment FA 15).** The review takes the layout
> of Figma's import review (93-2, 100-2). These changes replace the parts of
> §1, §9 and §10 that they contradict.
>
> - **Header.** *Review import*, then where the file came from (*Pasted JSON*
>   or the file's name) and its row count. **Start again…** asks *Start
>   again?*, says how many answered rows and changed values it drops, and goes
>   back to pick or paste a file. Leaving `/import` still asks *Discard this
>   import?*.
> - **Banners across the top.** The CA/PA statement (§9), then the Starting XI
>   as one line in a bar that opens to the details §10 lists. It no longer
>   sits under the panes.
> - **Status tabs replace the header's counts:** All, Needs you, Updates,
>   Adds, Unchanged and Not imported, each with its count. Updates, Adds,
>   Unchanged and Not imported count as the result notice does; Needs you
>   holds every row whose badge has a `!`. A tab shows its rows in file order,
>   so §1's rule holds within it. A row you answer stays in the list until you
>   move off it or change tab, even once it no longer belongs there. The tabs
>   are one Tab stop: ← → Home End move between them. `!` goes to the Needs
>   you tab when the row it finds isn't on the current one.
> - **List rows** show the tick, the row number, the name, the file's current
>   ability as stars, and the badge. An ambiguous row's badge reads
>   `ambiguous` for all three reasons; the detail pane says which.
> - **The commit bar** counts what is left: blockers (ambiguous rows and ↻
>   rows to check, which block Import) and optional reviews (the other `!`
>   rows). Under that it gives what blocks Import or the result notice.
>   **Resolve <name> →** goes to the first blocker and into its details.

> **Amended 2026-12-19 (Figma alignment FA 16).** The detail pane and the
> comparison take the look and copy of Figma 93-2, 110-2, 52-2, 43-2, 131-4,
> 47-2 and 53-2. These changes replace the parts of §§1–5 and §7.1 that they
> contradict.
>
> - **Header.** The name, then nation, age and positions, *Row n of m* and
>   the *Import this row* tick, above the reload box. The tick moves out of
>   §1's order; the rest of it holds.
> - ***Imports as*** reads *undecided* for an exception and "a new player"
>   ("no one in your squad has this name" or "your choice") for an add.
>   **Change…** opens the one select, with *Esc keeps <name>.* under it.
> - **The comparison** is a table of Age, Nation, Positions, Current ability,
>   Potential and Contract expires, each line labelled *This row* or the
>   player's name, under a line saying why the row needs you. The answers
>   are **Same player** / **No, add as a new player** for a possible match,
>   **This one** and **Neither: add as a new player** for `several`, and
>   **This one**, an add (**No, add as a new player** with one candidate,
>   **Neither…** with more) and **Keep them deleted** for `target_gone`.
> - **The diff** is the *Change Row* table: Player field, Current squad,
>   → Import file, Keep. A drop reads **↓ lower than now**. A kept field
>   stays in its row as *Keeping <value> · Undo* until it is undone or
>   corrected to something else. Under the table: *N other fields match your
>   squad. Fields the file leaves empty are never cleared.*
> - **An add** shows *Arrives with*: both ratings, best position, the
>   Starting XI slot, then each other field the file gives.
> - **The row's fields (§4)** fold into **Correct this row**, which opens on
>   arriving at a rejected or refused row and otherwise starts closed.
> - **§7.1's text forms** gain stars in the diff, the comparison and *Arrives
>   with*: each rating shows its stars beside its text form, which stays.
> - **The Starting XI bar** says when the import adds a formation, and the
>   details end with how many rows arrive outside the eleven.

> **Amended 2026-12-21 (FE 12).** Many exceptions can be answered at once.
>
> - **Resolve all…**, at the end of the tab row on every tab, answers every
>   unanswered row of a kind: ambiguous rows as new players or left out,
>   possible matches used or added as new, and rejected rows left out. Each
>   writes the decision its single-row answer would, so §2's "the comparison is
>   the only way to answer" now has this one exception. *This one* stays
>   there: it needs the comparison.
> - **Two rows close to one player** both land on them under *Use every
>   possible match*, and so become a `collision` to resolve.
> - **A row given a player** counts as answered even when another row lands on
>   them too, so an action changes only the other row. Two rows both given one
>   player are resolved in the comparison.
> - **A line above the list** names the rows changed, with **Undo**, which puts
>   back their answers and ↻ marks but keeps answers given and values
>   corrected by hand since. A conflict's reload drops it.
> - **Rows answered this way** stay in the list until you change tab, not only
>   while active.

## Consequences

- **The shared package releases the CA-not-above-PA rule** (§8): client ticket
  *Release the CA-not-above-PA rule in the shared package*. It belongs in the
  same `0.4.0` as `selected_slot` and the DM/ST rename (client tickets 28 and
  29), so the format and the validators change once.
- **ADR 0006 §3 is amended** by §7: no text beside the stars, the ceiling hidden
  until it differs, and headroom contrasting with empty stars. The create form
  builds to this, not to the original §3.
- **ADR 0014 §4's unchanged fold** is replaced by an `unchanged` badge in file
  order (§1). ADR 0014's proposal, batch and commit are unchanged.
- **ADR 0015 §2's compact grid in the review** gives way to the full grid in
  the detail pane (§4). The grid itself is unchanged.
- **One comparison component** serves all four exceptions (§2). It reads the
  proposal and the club slice and needs no state of its own. The review screen
  keeps ADR 0014's two pieces of state, plus **the set of rows marked ↻ and
  each one's "before" description**. Both are reset by the next reload or a
  commit.
- **The list's keyboard contract and the ↻ blocking get a Vitest browser-mode
  suite** in real Chromium, as the select and the grid did.
