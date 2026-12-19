# ADR 0030 — A target carries an optional expected wage, for reference only

Status: Accepted (2026-12-18, building FA 10)
Date: 2026-12-16
Deciders: author + Claude Code session (design critique of the Transfers screen in Figma)
Source: Figma, FM Squad Planner, Screens › Transfers (the frames from *a plan in
progress* to *not saved yet*)
Amends: ADR 0023 §1 (the buy list's columns) and §6 (what Sign… prefills);
ADR 0006 (the `sign` entry prefills the wage)
Related: server ADR 0002 (the transfer plan tables); the design note's *Wage
budget tracker* (the "current bill only" boundary)

## Context

A design critique of the Transfers screen found the user doing wage arithmetic
in the Notes column, for example "£3.5k/wk wage · £5.95k/wk left". A target
holds a name, a position, a priority and notes (ADR 0023), so a planned
signing's cost had nowhere to go except free text.

Two parts of the design note limited the fix:

- **The wage budget tracker shows the current bill only.** The author made it an
  explicit v1 boundary that nothing projects what the bill becomes after a
  season's planned sales and signings.
- **"Headroom" is already a glossary term.** It names the grey stars between a
  potential ability's floor and its ceiling. The budget screen and the
  Transfers summary both used "wage headroom" for something else.

On 2026-12-16 the author ruled:

- A target gets an **expected wage**, kept as reference only. The "current bill
  only" boundary stands.
- The bill against the budget reads **under budget** or **over budget**, never
  "headroom".

## Decision

### 1. The data: an amount and its period, both or neither

- `transfer_plan_targets` gains `expected_wage_amount` (money, nullable) and
  `expected_wage_period` (the `wage_period` vocabulary, nullable).
- They are set together or not at all, the same pairing as `players.wage_amount`
  and `players.wage_period`. In the shared package this is a refinement on
  `transferPlanTargetSchema`. In the server DDL it is
  `check ((expected_wage_amount is null) = (expected_wage_period is null))`.
- `null` means **no expectation recorded**. It is not `0`, which is a real
  expected wage (a free transfer on no wage).
- The period travels with the amount, as it does for players, so a figure stays
  unambiguous even if the season's budget period later changes.

### 2. Entering it: one cell per buy row

- The buy table gains an **Expected wage** column between Priority and Notes.
  On a phone, the field sits between Role and Notes in each target's card.
- The cell is a text input. It takes a whole or decimal amount, with or without
  the currency symbol and thousands separators. Anything else is refused with
  *Enter the wage as a number, such as 3,500*.
- The amount is stored in the **active season's wage budget period**. If the
  season has no budget yet, it is stored per week, which is how FM shows
  transfer wages.
- It displays as the player wage does, with the save's display currency and
  FM's abbreviation: *£3,500 p/w*. An empty cell shows the placeholder *£ p/w*.
- Clearing the cell stores `null` for both columns.
- The blank row (ADR 0023 §6) does not offer it. A target is added first, then
  given a wage in its row.
- Signed targets keep their expected wage, and it stays editable like every
  other field.

### 3. Reference only: it never moves the bill

- An expected wage never counts toward the wage bill. A target adds to the bill
  only once signed, as a player with a wage.
- The Transfers screen shows **no total of the buy list** and no projected bill.
  Its summary keeps the current figure: *2025/26 plan · 2 to sell · 5 targets to
  sign · 1 signed · £9,450 p/w under budget*.
- Lifting the "current bill only" boundary is a separate decision for the design
  note. This ADR does not make it.

### 4. Signing prefills the wage

- Sign… (ADR 0023 §6) and the squad screen's *Sign a player* picker open the
  create form with `wage_amount` and `wage_period` prefilled from the target's
  expected wage, when it has one.
- The user can change it. The player's wage never writes back to the target,
  and editing the target afterwards never changes the player, so the plan still
  records what was expected.

### 5. The bill reads "under budget" or "over budget"

- Wherever the bill is compared with the budget, the copy is *£9,450 p/w under
  budget*, *£1,200 p/w over budget* or *On budget*.
- "Headroom" stays reserved for potential ability.

## Amendment to ADR 0023

- §1: the buy list's columns are Target, Position group, Role, Priority,
  **Expected wage**, Notes and the row actions.
- §6: Sign… prefills the expected wage as well as the name and role.

## Amendment to ADR 0006

The `sign` entry prefills **wage amount and period** from the target, alongside
the name, role and position it already prefills. The keyboard behaviour is
unchanged.

## Consequences

- **A new task, *Add the target's expected wage to the shared package*,** carries
  §1. It amends server DDL with a migration for the two columns and the check,
  so it is recorded on both maps. The server's fixtures, `apply` tests and
  capacity accounting for targets need the new columns.
- **The budget screen's copy changes.** `headroomText` in
  `src/lib/wage-budget/wage-text.ts` reads "headroom" today and becomes the
  §5 wording. Its tests change with it.
- **The display currency is not yet shown.** `wageText` prints *12,500 p/w*
  with no symbol, so §2's *£3,500 p/w* needs `display_currency` threaded into
  it. That fix is shared with every wage the app shows.
- The glossary gains **Expected wage**, and its **Target** and **Wage budget**
  entries are amended. The design note's *Wage budget tracker*, *Signing a
  player* and transfer planner entries are amended to match.
- The Figma Transfers frames already show the column, the phone field and the
  summary wording.
