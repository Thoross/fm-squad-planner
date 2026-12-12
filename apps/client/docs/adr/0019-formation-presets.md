# ADR 0019 — Formations: ten frozen presets, always eleven, and a shape change that carries players over

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/26-formation-templates.md`
Related: ADR 0001 (one home per rule; Group B is the shared package's), ADR
0005 (the one select), ADR 0007 (depth-slot assignment, "Not in this
formation"), ADR 0009 (`/new` and take over), ADR 0014 (the import infers a
formation from the starting eleven), ADR 0015 (the pitch grid and the DM/ST
rename); server ticket 07 (the `formations` and `formation_positions` DDL)

## Context

The design note leaves "whether formation templates ship as presets and which
ones" to the builder. The data model already exists. A formation is a named,
club-scoped tab, and its positions are rows of `formation_positions`, one per
slot code, each with a `depth` (default 2) and two nullable roles.
`clubs.active_formation_id` is nullable.

ADR 0014 §7 already brings formations into existence by inference: an
imported starting eleven with no matching formation proposes a new one, named
from its outfield bands. Matching is by **exact slot-code set**, never by name.
`formations.name` is free text with no uniqueness constraint.

So a formation's shape is just a set of slot codes, and ADR 0015's pitch grid
already picks a set. Presets are a convenience on top of a path that already
works.

## Decision

### 1. Ten presets ship

| Name | Outfield slots (all include `GK`) |
|---|---|
| 4-4-2 | DL DCL DCR DR · ML MCL MCR MR · STL STR |
| 4-2-3-1 | DL DCL DCR DR · DML DMR · AML AMC AMR · ST |
| 4-3-3 (holding DM) | DL DCL DCR DR · DM · MCL MCR · AML AMR · ST |
| 4-3-3 (flat three) | DL DCL DCR DR · MCL MC MCR · AML AMR · ST |
| 4-1-4-1 | DL DCL DCR DR · DM · ML MCL MCR MR · ST |
| 4-4-1-1 | DL DCL DCR DR · ML MCL MCR MR · AMC · ST |
| 4-4-2 diamond | DL DCL DCR DR · DM · MCL MCR · AMC · STL STR |
| 3-5-2 (wing-backs) | DCL DC DCR · WBL DM WBR · MCL MCR · STL STR |
| 5-3-2 (wing-backs) | DCL DC DCR · WBL WBR · MCL MC MCR · STL STR |
| 3-4-3 | DCL DC DCR · ML MCL MCR MR · AML AMR · ST |

They cover the back-four, back-three and wing-back families. They are not
FM's complete list, because any variant is a few clicks away on the grid.
Rejected: FM26's full tactic list, because it has to be transcribed, checked,
and kept in step with FM27, all for shapes almost nobody picks. Also rejected:
no presets, which makes a hand-built club's first formation eleven clicks.

### 2. Presets are frozen copies in this repo

`src/lib/formations/presets.ts` exports a `const` array of `{ name, slots }`.
Choosing a preset **copies** its slots into a new formation, and nothing
records which preset it came from. Once created, a formation belongs to the
user.

A unit test checks every preset's slot codes against the shared catalogue, so a
catalogue rename breaks the build instead of shipping silently. The presets
are written with the post-0.4.0 codes (`DM`, `ST`, ADR 0015 §4), so they can't
land before that release.

Rejected: the shared package's `./catalogue`, because the server never reads
presets. Also rejected: a `template_id` reference, which costs a DDL column, a
server change and a wire bump to support "the preset changed, so update my
formation", which nobody wants.

### 3. A preset sets slots only

Every position created from a preset gets `depth` 2 and null roles, exactly as
the import does. Depth and roles are what the user tunes once the chart is in
front of them, and defaults that differ between creation paths would make two
identical shapes behave differently.

Positions' `sort_order` follows **the grid's reading order**: `GK` first, then
from defence upwards, each row left to right. One helper in
`src/lib/formations/` builds a formation's positions from a slot set. The
preset path, `/new`, the "+" tab, change shape and the import (ADR 0014 §7)
all use it, so no two paths can disagree.

### 4. Naming: the preset's name if the set matches, otherwise the bands

A slot set that **exactly matches a preset** is named after that preset. Any
other set gets ADR 0014's band name, counted per grid row from defence
upwards. This applies to the import's inferred formation and to every grid
dialog. The name is always editable.

Band names can collide: `4-3-3 (flat three)` and a Christmas tree both band to
`4-3-2-1`. That's cosmetic, because names are never identity and matching is
by slot set. Rejected: band names everywhere, which would call a 3-5-2
`3-3-2-2`. Also rejected: tweaking the band rule (for example counting
wing-backs as defenders), which still misnames the holding-DM 4-3-3 and is
harder to explain.

In the grid dialogs, **the name follows the grid until the user types in it.**
From then on it is theirs and nothing overwrites it. Clearing the field
returns it to following the grid.

### 5. A formation is exactly eleven slots, one of them `GK`

This becomes a Group B rule in the shared package, **`formation_size`**: a
formation and its positions, checked on the save's end state by
`validateSaveAfterBatch`. It holds for every path: local, the API and JSON
import. The grid dialog shows "n of 11" and won't save until the count is
right. It ships in the next package release, with the other pending rules.
There is no live data, so nothing has to be migrated.

Rejected: enforcing it in the dialog only, which lets the API and JSON import
accept a 14-slot formation (the drift ADR 0001 exists to prevent). Also
rejected: no rule, since FM never has a tactic like that and depth risk on a
partial shape says nothing about the team.

One consequence: a shape change must be a single batch, because no
intermediate state of 10 or 12 may persist.

### 6. A new club asks how its squad will start

`/new` and "Take over a new club" (ADR 0009 §§6–7) both ask **"How will you
start the squad?"**:

- **Import from FM** (the default). No formation is created. After the batch
  the user goes straight to `/import`, and the inferred formation becomes the
  active one because the club has none (ADR 0014 §7).
- **Build it by hand.** A **Formation** field appears with the ten presets and
  *Custom…*. A preset is written in the same write as the club and made
  active: the `createSave` at `/new`, the take-over batch otherwise. *Custom…* lands on the
  depth chart's empty state with the grid dialog open. Either way the user
  lands on the depth chart, not on the empty squad.

A club with no formation shows the depth chart's empty state ("Pick a shape":
the presets and *Custom…*), and depth risk and summaries say there's no
formation yet.

Rejected: always starting with no formation, the author's call for the
import path only. Also rejected: creating a default 4-4-2 with every club,
which would leave a stray tab beside every imported club's real shape.

### 7. New formation: the "+" tab

A **"+"** at the end of the formation tabs opens the grid dialog: the preset
list above the grid (picking one fills the grid), the Name field (§4), the
"n of 11" count, and Save. Saving creates the formation and its positions in
one batch, appends it as the last tab, opens it, and makes it active. The
active pointer moves when you switch tabs, and this counts as a switch.

**The same slot set twice in one club is allowed.** Two 4-3-3s with different
roles is a real FM habit. The import already picks one deterministically: the
active formation first, then `sort_order`.

### 8. Change shape carries players over, one-to-one

"Change shape…" on a formation tab opens the same grid dialog, pre-filled with
the current eleven. A preset can replace the selection. The name is left
alone. Because both shapes have eleven slots (§5), a change removes exactly as
many codes as it adds.

- **Kept codes** keep their position row: id, `depth`, roles and depth slots.
- **If any removed code has players, a "Move players" step follows.** It has
  one row per such code: `MCL (Xhaka, Jorginho) → [select]`. The select is ADR
  0005's, and its options are the **added codes** plus *Nobody: they stay in
  the squad*. Each added code takes at most one removed code, and a taken code
  is greyed out in the other rows.
- **Pairings are pre-filled**: same position group first (`DM → DML`), then
  the nearest grid cell, same side first (`AML → ML`). Nothing moves until the
  user confirms. *Clarified 2026-11-18 (client ticket 14):* same side only
  breaks a tie between cells equally near, so distance outranks it. The
  removed codes that have players are paired best fit first, and each added
  code is taken once.
- **A move carries the whole chart**: ranks 1..n in the same order, and the
  removed position's `depth`. **Roles carry over only when both codes share a
  position group.** Otherwise they are null, because the DDL restricts roles to
  the group.
- Players moved to *Nobody* go to "Not in this formation" (ADR 0007), and the
  step's summary names them. No player is ever destroyed by a formation edit.

It's all one batch: position deletes (the cascade takes their depth slots),
position creates, and depth-slot creates on the new positions. There's never
a clash to resolve, because added positions start empty.

Rejected: a fixed shape with "Duplicate", which makes FM's routine
4-3-3 → 4-2-3-1 switch a rebuild. Also rejected: displacing without a carry-over,
the author's call.

### 9. Deleting a formation

A confirmation names the players who leave the chart. The DDL cascades the
depth slots and nulls `active_formation_id`. In the same batch, if the deleted
formation was active, **the first remaining tab becomes active**. Deleting the
last formation returns the chart to the empty state of §6. Renaming and
reordering tabs are plain edits.

## Consequences

- **Amends ADR 0014 §7.** The inferred formation's name is the matching
  preset's when the slot set equals one, and its positions are built by the
  §3 helper (`sort_order` in grid reading order).
- **Amends ADR 0009 §§6–7.** `/new` and take over ask how the squad will
  start, and the hand-built path lands on the depth chart.
- A new shared-package rule, `formation_size`, joins the 0.4.0 release with
  `selected_slot`, the DM/ST rename and CA-not-above-PA. It's a constraint on
  the server too, since its batch validation runs the package's Group B.
- `src/lib/formations/` is plain `.ts`: presets, the positions builder, the
  name rule and the pairing suggestion are pure functions, and the
  dialogs only render them.
- The glossary gains *Formation preset*, and *Formation* states the eleven.
- **The design note is amended** in the same session: the "whether formation
  templates ship" item in what's left to the builder.
