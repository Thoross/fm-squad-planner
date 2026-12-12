# ADR 0015 — A player's positions are edited on a pitch grid; the catalogue says DM and ST; best position is a base position

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/22-multi-valued-positions-control.md`
Prototype: branch `prototype/positions-control` (`/prototype/positions`,
`src/lib/prototype/positions/`)
Related: ADR 0005 (the one select), ADR 0006 (the create form, Enter saves),
ADR 0007 (the depth chart's grid model), ADR 0014 (the import pipeline and its
"won't be imported" group); server ADR 0008 (the canonical import format)

## Context

A player's `positions` is a **set** of the catalogue's 24 slot codes, and the
set is required. The one select (ADR 0005) is single-valued, and its
Consequences left the multi-valued case open. Two screens need it: the player
editor, and the import review screen, where the user fixes positions before
committing (design note; ADR 0014).

Sets are large. A plain centre-back is three codes (`DC`, `DCR`, `DCL`), and a
central attacking midfielder who can play deeper is six. Picking codes one at a
time is too much work, so whatever wins needs a way to take a whole group at once.

The prototype walked three variants by keyboard, each in a mock editor and a
mock review table:

- **A — chips on the one select.** Rejected. It has to break ADR 0005 in three
  places: Enter toggles rather than picks, a bare Tab must add nothing (or it
  silently adds `GK`), and `aria-selected` has to mean *chosen*. And because the
  chips sort into catalogue order, ⌫ removes the last code in the catalogue, not
  the one just added.
- **B — a pitch grid.** Chosen by the author.
- **C — typing FM's notation** (`D (RC), WB (R)`). Rejected. It is fast for
  someone who knows the notation, but you can't discover it by looking, and it
  is just a text field to a screen reader.

Walking the prototype also corrected the catalogue's own names (§4) and limited
best position to base positions (§5).

## Decision

### 1. The positions control is a pitch grid, one Tab stop

The 24 slot codes are laid out as FM's tactics screen, attack at the top and the
left side on the left:

```
        STL  ST   STR
  AML   AMCL AMC  AMCR  AMR
  ML    MCL  MC   MCR   MR
  WBL   DML  DM   DMR   WBR
  DL    DCL  DC   DCR   DR
             GK
```

It is **one Tab stop**, the same model as the depth chart (ADR 0007): an ARIA
`grid` with `aria-multiselectable="true"`. Cells are `gridcell`s with a roving
`tabindex`, and **`aria-selected` means the code is in the set**. Each cell's
accessible name is `<code>, <position group>`.

| Key | Effect |
|---|---|
| ← → ↑ ↓ | move, skipping gaps; ↑/↓ into a gap lands on the nearest cell in that row; stops at the edge |
| Space | toggle this code |
| Shift+Space | toggle this code's **whole group** (on `DCR`: `DC`, `DCR`, `DCL`), all on unless all are already on |
| letters | type-ahead within 800 ms (`amr`), exact code first, else the first code starting with what was typed |
| Enter | not the grid's: it falls through and **saves the form** (ADR 0006 §4) |
| Esc | not the grid's: it propagates to the modal |

The pointer toggles with a click, and Shift+click takes the group. On entry, the
cursor sits on the first chosen code, or on `GK` if none is chosen.

The grid is **not** built on ADR 0005's select, and it doesn't change it. The
select stays single-valued.

> **Amended 2026-11-17 (client ticket 09):** the grid has a **base-positions
> variant** (`variant="base-positions"`) that shows only the 14 base positions
> (§5) in the same places, with the
> side-of-centre slots (`DCL`, `DCR`, `DML`, `DMR`, `MCL`, `MCR`, `AMCL`,
> `AMCR`, `STL`, `STR`) left as gaps. Those slots are where a formation puts a
> player, so they matter on the formation screen, not in a player's own
> positions. The create form uses the base variant, so a centre-back added
> there is `DC` alone, not the three codes. Arrows skip the gaps, type-ahead
> and Shift+Space reach only the codes shown, and the cursor enters on a
> chosen code the grid shows, or `GK`. Whatever puts a player in a slot reads a
> side slot through its base (`baseOf`). The 24-slot grid stays for the import
> review (§2), in its compact size there, since a file's positions may name
> side slots.

### 2. One control in both places; a fixed column in the review

The editor shows the full-size grid with a muted line that teaches the keys.
The import review shows a **compact** grid in each row. **The review table
uses fixed column widths** (`table-layout: fixed`), so a row's status text or
error never moves a picker sideways.

### 3. An empty set is refused at save

Removing the last position is allowed, so the grid never fights the user.

- **Player editor:** Save is refused with *A player needs at least one
  position*, and focus moves to the grid.
- **Import review:** a row with no positions moves to **"won't be imported"**
  (ADR 0014), which never blocks the commit. A row whose file positions were
  all unknown (`LB;LWB` → `slot_code_unknown`) arrives empty and lands there
  until it is fixed.

### 4. The catalogue says DM and ST

`DMC` and `STC` are not FM positions: FM's are plain **DM** and **ST**. The
catalogue's slot codes are renamed, along with their side slots:

| Was | Is |
|---|---|
| `DMC`, `DMCL`, `DMCR` | **`DM`, `DML`, `DMR`** |
| `STC`, `STCL`, `STCR` | **`ST`, `STL`, `STR`** |

This is a rename of the codes in the shared package's catalogue, not a display
alias. Nothing is stored yet, so no data migrates. The other 18 codes are
unchanged. Their groups are unchanged too, so the role catalogue, which is keyed
by group, is untouched.

### 5. Best position is a base position, and the package enforces it

A player's **best position** is one of the **14 base positions**:

`GK DL DC DR WBL WBR DM ML MC MR AML AMC AMR ST`

A side slot folds into its centre: `DCR`/`DCL` → `DC`, `DML`/`DMR` → `DM`,
`MCR`/`MCL` → `MC`, `AMCR`/`AMCL` → `AMC`, `STL`/`STR` → `ST`.

- **The shared package enforces it.** `best_position` validates against the
  14, on both halves, instead of any slot code.
- **Import folds rather than rejects.** A row whose best position is a side
  slot is stored as its base, so a `DCR` best position is stored as `DC`.
- **The best-position select** is the one select (ADR 0005), fed by the base
  positions of the player's current set, de-duplicated. If the set stops
  covering a base, that base drops out of the options and the field is cleared.

### 6. A set is shown as the base positions it covers

Wherever a player's positions are summarised (the review's status, the squad
list), they are written in **FM's notation over base positions**:

- Any slot of a side counts for that side, so `DCR` alone reads **D (C)**,
  `DCR;DR` reads **D (RC)**, and `DMR;DML` reads **DM**.
- Neighbouring prefixes with the same sides merge as FM does, as in
  **M/AM (C)** and **WB/M/AM (R)**.
- `GK` and `DM` carry no sides.

The summary drops detail on purpose. The grid is where the exact slots are seen
and changed.

## Consequences

- **The shared package releases the rename and the best-position rule**,
  alongside `selected_slot` (client ticket 28) in the same `0.4.0`. This is
  client ticket 29. The import format's `positions`, `selected_slot` and
  `FIELD_GUIDE` all speak the new codes, and the regenerated
  `docs/import-format.md` shows them.
- **The AI import prompt (ticket 21) teaches the new codes**, and it waits on
  that release.
- **The import review screen (ticket 23) receives the compact grid**, its fixed
  column and §3's empty-row rule.
- The production grid gets a Vitest browser-mode suite in real Chromium, as
  ADR 0005's select did. It covers the key table, gap skipping, group toggle,
  type-ahead, and Enter reaching the form.
- The shared glossary's *Positions* example is corrected, since `D (RC), WB
  (R)` expands to `{DC, DCR, DCL, DR, WBR}`. The glossary also gains *base
  position*. The design note's catalogue line (`DMC…, STCL`) is stale until the
  note is amended.
