# ADR 0005 — The one select component

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/08-select-component.md`
Prototype: branch `prototype/select-component` (`/prototype/select`,
`src/lib/prototype/select/`)

## Context

The design note fixes the keyboard contract for one select component, used
for player, role, country and position, and that contract is not open:

- it opens with focus already in the filter input;
- typing filters;
- Up/Down move the highlight, and Enter picks;
- Esc closes without changing the value;
- **Tab commits the highlighted option** and moves on;
- there is a consistent way to clear the value from the keyboard;
- the player variant ends the list with `＋ Create "<typed name>" as a new
  player`, reachable with Enter.

Two of the original app's four named failures live in this component. The note
does not say how it is built. This ADR records that, and the behaviour the
contract leaves unsaid.

## Decision

### 1. Hand-rolled, not a headless library

No headless Svelte or framework-agnostic combobox that was checked commits on
Tab. The `Tab` keydown branch in each one was read directly:

| Library | Version | On Tab while open |
|---|---|---|
| `bits-ui` Combobox | 2.20.6 | `handleClose()`: closes, selects nothing |
| `@melt-ui/svelte` combobox/listbox | 0.86.6 | `closeMenu()`: closes, selects nothing |
| `melt` (next) Combobox | 0.44.0 | no Tab handling; blur closes |
| `@zag-js/combobox` | 1.47.0 | `INPUT.BLUR` → idle; reverts custom input, selects nothing |

Every one would have to be overridden on the component's defining behaviour.
None of them has a place for a row that is not in the dataset (the Create row)
either. The component is about 250 lines of Svelte, so it is written in-house.

### 2. Accessibility: the ARIA 1.2 combobox with a listbox popup

- The `<input>` is the control: `role="combobox"`, `aria-autocomplete="list"`,
  `aria-expanded`, `aria-controls` → the listbox, and `aria-activedescendant`
  → the highlighted row. DOM focus never leaves the input, which is how "no
  focus hop" holds.
- The rows are `role="option"` in a `role="listbox"`, and `aria-selected`
  marks the highlighted row.
- **The Create row is also a `role="option"`**, with a distinct id
  (`<id>-create`) and distinct styling. ARIA has no "action row" role, and an
  option is what a screen reader can reach with the same keys. It is part of
  the listbox even though it is not part of the dataset.
- **A polite live region**, debounced about 350 ms, announces the filtered
  count. When the Create row is present it adds
  `Create "<text>" as a new player is available, last in the list`.
- Pointer rows `preventDefault` on `pointerdown`, so clicking never blurs the
  input.

### 3. One implementation, four uses: options in, keys out

The component takes `options: { key, label, detail?, search?, lead? }[]` and
binds `value: string | null` to a **key**. Variants differ only in what they
pass:

- **Player**: the squad, plus `create(typed)`. The `create` prop is the only
  difference, and it adds the trailing row.
- **Position**: slot codes, with the position group as `detail`.
- **Role**: `key` is `<position group>::<name>` and never the name alone,
  because the in-possession catalogue repeats names across groups. In a depth
  slot the group is known, so the list is that group's roles alone. A
  cross-group list shows the group as `detail`.
- **Country**: `lead` carries the flag. See *Consequences* for where the list
  comes from.

> **Amended 2026-11-17 (client ticket 08):** `lead` is no longer a field of
> an option. It is a `lead` snippet prop on the select, given each option and
> rendered before its label and before the picked one's while closed. ADR 0013
> §5 draws flags as `flag-icons` SVG images and rejects emoji, so a flag can't
> travel as a glyph string. The options are `{ key, label, detail?, search? }[]`.

> **Amended 2026-11-18 (client ticket 14):** an option may be `disabled`. It
> is drawn greyed with `aria-disabled`, stays in the list and can be
> highlighted, but Enter, a click and Tab never pick it. Change shape's Move
> players step (ADR 0019 §8) needs this to grey out a code another row has
> taken. The options are `{ key, label, detail?, search?, disabled? }[]`.
>
> **Amended 2026-12-20 (FE 03):** the whole select may be `disabled`. The
> input is disabled, so it leaves the Tab run and cannot open, and the clear
> button is hidden, so a disabled select cannot be cleared either (§4). The
> placeholder can say why, as the player form's Best role does until positions
> are picked.

Filtering is token-wise substring matching over `label`, `detail` and
`search`. It ignores case and folds diacritics (`ode` finds Ødegaard, with `ø`,
`æ`, `ß`, `ł` and `đ` folded by hand). Label-prefix matches come first, and
catalogue order is kept otherwise.

### 4. The behaviour the contract leaves unsaid — the author's calls

- **Clearing is a × button in the Tab order** (prototype variant A), shown only
  when the select holds a value and is not `required`. The author chose it over
  a Delete-key shortcut (B) and a "None" row (C). This has a cost, and it is
  accepted: **a clearable select with a value is two Tab stops**, and right
  after a Tab-commit the next stop is the × that the commit just created, not
  the next field.
- **The Create row shows whenever the typed text is not exactly an existing
  player's name**, even when it partly matches (`Gab` → three Gabriels, then
  Create). Matching zero players is not the condition, because a player the
  import missed often shares part of a name with someone in the squad.
- **Tab never creates.** With the Create row highlighted, Tab closes the list
  and moves on. Creating opens the create form (ticket 09), so it takes Enter or
  a click.
- **Something is always highlighted once the list is open**: the current value
  if there is one, otherwise the first option. So opening an empty select and
  pressing Tab commits the first option, while opening a filled one and
  pressing Tab keeps its value. Typing highlights the first match.
- **Shift+Tab commits exactly as Tab does.**
- **Tabbing through a closed select does not open it**, so moving through a form
  changes nothing.
- **Esc while open is the popup's.** It is stopped there, so the add-player
  modal does not close. Esc while closed propagates to the modal.
- **Leaving by pointer (blur) is treated as Esc**, so nothing changes.
- **Enter while open never submits the surrounding form.**
- **A picked label is left unselected.** *Amended 2026-11-17 (client ticket
  09):* a pick no longer selects the label it shows, so it reads as a value.
  Typing into a closed select instead opens it on a fresh filter of what was
  typed, so typing after a pick still never appends to the label. Space opens
  it as ↓ does, and shortcuts (Ctrl, ⌘, Alt) leave it closed.

## Consequences

- The keyboard contract is tested under Vitest browser mode in real Chromium.
  The prototype's 17 tests on `prototype/select-component` are the template for
  the production suite.
- **A multi-value position select is not covered.** A player can cover several
  positions, and the import review screen lets the user fix them. This
  component is single-valued, so how several positions are picked is still
  open.
- **The country list has no source.** The shared package leaves countries to
  "ISO, in reference tables", but FM's nations are not ISO 3166: England,
  Scotland, Wales and Northern Ireland are separate nations. The prototype uses
  a stand-in list. Choosing the real list is its own ticket.
- Ticket 09 (expand-in-place add-player) receives `create(typed)`. The typed
  text prefills the name, and Esc in the form returns focus to this input.
