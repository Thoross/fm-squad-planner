# ADR 0023 — The transfer planner: two tables edited in place, and a target may be a position

Status: Accepted
Date: 2026-11-14
Amended by: ADR 0030 (a target's expected wage: §1's columns, §6's prefill)
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/36-transfer-planner-interaction.md`
Prototype: branch `prototype/transfer-planner`, route `/prototype/transfers`
Related: ADR 0004 (undoing Advance Season removes the season's plan), ADR 0005
(the one select), ADR 0006 (the one create form), ADR 0009 (the `/transfers`
route and its screen-local season picker); server ADR 0002 (the transfer plan
tables)

## Context

The design note fixes what a transfer plan holds: one plan per season, with a
sell list of existing players and a buy list of targets, each with a priority
and notes. It also fixes the *Sign a player* flow, which starts on the squad
screen, opens the create form (ADR 0006) and keeps the signed target, linked to
the player it produced. ADR 0009 names `/transfers` and gives it a season picker
local to the screen, where a past season stays editable. Advance Season never
touches plans, and a plan is created only when the user asks.

The interaction was not specified. A prototype built three variants:

- **A:** two tables, every cell edited in place.
- **B:** one agenda in priority bands, with each row opening a dialog.
- **C:** a list beside a detail pane.

The author chose **A**.

Two facts constrained the choice:

- Server ADR 0002 stores priority as `high`/`medium`/`low` and gives entries
  **no rank column**. A hand-made order cannot be stored.
- The shared schema required a target `name`. The author ruled that **a target
  is not necessarily a player: it can be a position.**

## Decision

### 1. Layout: two tables, stacked, every cell edited in place

`/transfers` shows the shell header (ADR 0009 §12), the season picker, then:

1. **Plan notes**, a textarea above both lists, holding `transfer_plans.notes`.
2. **The sell list**, a table with columns Player (name, then group, age and
   wage, read-only), Priority, Notes and a remove button (×).
3. **The buy list**, a table with columns Target, Position group, Role,
   Priority, Notes and ×, plus the row actions from §6.

Every editable cell is a live control that writes through the save's queue
(ADR 0009 §2) as it changes. There is no edit mode, dialog or Save button, so
the keyboard path is the Tab order, which runs row by row.

> **Amended 2026-12-18 (figma alignment ticket 09):** the screen reads
> **Buy, then Sell, then Plan notes**. Under the title a summary line counts
> the plan (*2027/28 plan · 2 to sell · 4 targets to sign · 1 signed*) and,
> for the active season with a budget, how the wage bill sits against it
> (*· 8,000 p/w under budget*), then *Every change on this screen saves as
> you make it.* Both tables group their rows under **High / Medium / Low
> priority · n** heading rows, and the buy list's signed rows under
> **Signed · n**. Rows are still edited in place, so this is not the rejected
> option B: a band is a heading, not a dialog. The sell list gains
> **Contract ends**, and its player cell reads positions in FM notation, age
> and wage (*DM, M (C) · 33 yrs · 9,500 p/w*, or *No wage*).

Rejected:

- **B, priority bands with a dialog.** Each row was one Tab stop, but every edit
  took a round trip through a modal.
- **C, list and detail.** It hid all but one entry's fields.

### 2. The sell list has two ways in

- **On `/transfers`**, the one select (ADR 0005) sits at the foot of the sell
  table, labelled *Add a player to sell*. Its options are the squad, minus
  players already on this plan's sell list. Picking one adds a sale at
  `medium` priority and clears the select.
- **On the squad screen**, each player has a **Sell** toggle (`aria-pressed`).
  The squad screen always shows the active season (ADR 0009 §4), so the toggle
  acts on the **active season's** plan:
  - Toggling on adds a sale at `medium`. If that season has no plan yet, it
    creates the plan in the same batch. Flagging a player counts as asking for
    a plan.
  - Toggling off removes the sale, including its notes. There is no confirm,
    the same as the × on `/transfers`.

### 3. A target is a name, a position, or both

- `transfer_plan_targets.name` becomes **nullable**. A target must have a
  `name` or a `position_group`, or both. Blank text is stored as `null`.
- **Where it is displayed**:
  - It reads as its name if it has one, otherwise as its position: the group,
    followed by the role if one is set (`Centre-Back · Ball-Playing
    Centre-Back`).
  - This display is used everywhere a target is named: the buy list, the
    *Sign a player* picker and the confirm when Advance Season is undone
    (ADR 0004).
- **The schema change**:
  - It lands in the shared package as a refinement on
    `transferPlanTargetSchema`, with the package's wording for the rejection.
  - It lands in the server DDL as a nullable column plus
    `check (name is not null or position_group is not null)`.
  - Both are a new task (see *Consequences*).

### 4. Position group and role are two selects

The Position group and Role cells each hold the one select, and both can be
cleared.

- Until a group is chosen, Role is not a control. It reads *Pick a group first*
  and is not a Tab stop.
- Role options are that group's in-possession roles. Their keys are
  `<group>::<name>` (ADR 0005 §3).
- Changing the group clears a role that the new group doesn't contain.

Rejected: one combined select, with the group as `detail` and a bare group as
its own row. It mixed two kinds of row in one list.

### 5. Priority is a select, and the order follows from it

- Priority is the one select, `required`, with options High, Medium and Low.
  A new entry defaults to Medium.
- **Both lists sort by priority, then by when the entry was added.** There is
  no hand ordering and no keyboard reordering, because there is no rank to
  store. A request for a hand order is a schema change for the server, not a
  client feature.
- A row moves to its new place as soon as its priority changes. Focus stays on
  that row's Priority select.

### 6. Adding, signing and removing a target

- **Adding a target:** the buy table ends with a **blank row**, which has
  Target, Position group and Role cells and a dashed border. Pressing Enter in
  any of its cells adds the target once a name or a group is set. The target
  is added at `medium`, the blank row empties, and focus returns to its Target
  cell, so several targets can be typed in a row.
- **Sign…** is an action on every *outstanding* row of the **active season's**
  plan. Its accessible name is *Sign <target display>*. It opens the create
  form in the `sign` entry, exactly as the squad screen's picker does (an
  amendment to ADR 0006, below).
  - Past seasons' plans don't offer it. Signing makes a player in today's
    squad, and that belongs to the current plan.
- **Remove (×)** deletes the row, with no confirm, signed targets included.
  Removing a signed target leaves its player alone.
- **Signed targets are editable** in every field, as the author ruled. Editing
  one never changes the player it produced. There is no way to un-sign a
  target.

### 7. Signed targets: a toggle, a date and a link

- The buy list header has a **Show signed (*n*)** checkbox. It is off by
  default, held by the screen, never stored, and reset when you leave the
  screen, like the season picker.
  - Off, the buy list reads as outstanding business.
  - On, signed rows sort after the outstanding ones and are shaded.
- A signed row reads **✓ Signed 14/8/2027 — <player name>**, under its target
  cell. The name links to that player on `/squad`.
  - If the player has since been deleted, `signed_player_id` is `null` but
    `signed_at` is set (server ADR 0002). The row then reads *✓ Signed
    14/8/2027 — player since deleted*, with no link.
- If every target is signed and the toggle is off, the table body reads
  *Every target is signed*, and the blank row is still offered.

> **Amended 2026-12-18 (figma alignment ticket 09):** the signed line moves
> to the row's actions, in place of Sign…, and reads **Signed 14/8/2027**.
> That text is the link to the player on `/squad`, named *Signed 14/8/2027:
> <player name>*. Once the player is deleted it reads *Signed 14/8/2027 ·
> player since deleted*, with no link.

### 8. Seasons and empty states

- **A past season** is browsed with ADR 0009's picker. It shows *Viewing
  2026/27, a past season* and stays fully editable, apart from Sign… (§6).
- **A season with no plan** replaces both tables with *No transfer plan for
  2026/27* and a **Start a plan for 2026/27** button.
  - For a past season, the text says the plan can still be started to record
    what happened.
  - Nothing creates a plan without being asked, except the squad screen's Sell
    toggle (§2).
- **An empty plan** shows both tables in full, with *Nobody on the sell list*,
  the add select, and the buy table's blank row. There is no separate empty
  screen, because the controls you would use are the empty state.
- **No active season** points to season settings. The setup at `/new` and
  *take over a new club* both create a season, so this state is probably
  unreachable. It is kept as a guard.

> **Amended 2026-12-18 (figma alignment ticket 09):** the past-season banner
> adds *Its plan stays editable as a record of what was intended. Signing is
> for the active season only.* With no plan, the title's line reads *Nothing
> planned for 2027/28 yet.*, and the box uses the Figma copy above its start
> button. An empty sell list reads *Nobody is on the sell list.*

## Amendment to ADR 0006

The `sign` entry gains a second caller: the **Sign…** action on a `/transfers`
buy row.

- **Esc goes back to where the flow started.** From the squad screen's picker
  that is the picker, as before. From `/transfers` it is the **Sign…** button
  of the row it came from. The rule for keeping a dirty draft is unchanged.
- **A target with no name opens on Name**, not Age. Name is left empty, and
  Position is prefilled from the group where it narrows to one slot code, as
  before.
- After a successful save from `/transfers`, focus returns to that row. If
  *Show signed* is off, the row has left the list, so focus goes to the next
  outstanding row, or to the blank row if there is none.

## Consequences

- **A new task, *Release the optional target name in the shared package*,**
  carries the §3 schema change. It amends server DDL, so its resolution is
  recorded on both maps.
- The glossary's **Target** now says a target is a name, a position, or both.
- The design note's *Signing a player* section is amended: there are now two
  entry points to the flow, and the name is prefilled only when the target has
  one.
- There is no rank column, so manual ordering stays out unless the server
  schema changes. It is not planned.
