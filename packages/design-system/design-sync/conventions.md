FM Squad Planner is a squad-depth planning companion for Football Manager. Its users read FM every day, so the interface reads like FM where FM has a convention (stars, positions, dates, seasons) and stays quiet everywhere else. It is a dense tool for the keyboard: every common task works without a mouse, and colour never carries meaning alone.

This is the brand book for the design system in `packages/design-system`: shadcn-svelte primitives over bits-ui, styled by Tailwind v4 and pointed at the product's own tokens, plus the domain components (stars, positions, the one select). The design home is the FM Squad Planner Figma file; keep the two in step.

## Rules

- **Never hand-build a control the system has.** A button is `Button`, not a styled `<button>`; a select is `Select`, never a native `<select>` or a bits-ui combobox.
- **Don't restyle components.** Choose a `variant` and a `size`. Use `class` on a component, and Tailwind on plain elements, for layout only: flex, grid, gap, padding, margin, width.
- **Colours by role, never by value.** Use the semantic utilities: `bg-background`, `bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`, `text-destructive`. Never a hex value, and never a Tailwind palette colour such as `bg-blue-600`.
- **No theme provider.** Tokens are CSS variables on `:root`. Dark mode follows the OS; `data-theme="light"` or `"dark"` on `<html>` (or any ancestor) overrides it.

## Content fundamentals

- **Use the glossary's terms verbatim**: current ability, potential, headroom, depth chart, formation, slot, active season, Advance Season.
- **Sentence case** for labels, buttons and headings: _Save player_, _Contract & registration_. **Advance Season** is a named action and keeps its capitals.
- **Write as FM writes data.** Dates `31/5/2027`, seasons `2027/28`, ratings `3.5 FT` / `3.5 Y` / `2–4.5`, positions in FM notation (`M/AM RC`), slot codes as FM spells them (`DM`, `ST`, never `DMC`, `STC`).
- **Address the user as you, plainly.** "This save exists only in this browser." No exclamation marks, no emoji, no apologies.
- **Errors say what's wrong and how to fix it**, in one sentence: _A player needs at least one position_. _Current ability can't be higher than potential_.
- **Buttons say what happens**, and what is happening while it happens: _Download copies_, then _Downloading 2 of 3…_. A label ending in `…` opens something first: a dialog, or a picker such as _Clubs…_.
- **Name real things.** _No successor: Marcus Hale is 33_.

## Visual foundations

### Colour

- The page is `bg` (`bg-background`); panels and table headers `surface` (`bg-muted`); hover and tags `surface-2` (`bg-secondary`, `bg-accent`). A card is `raised` (`bg-card`) on `canvas`.
- Hairlines are `border` (`border-border`). Edges of controls and cards are the lavender `border-strong` (`border-input`).
- Body text is `text` (`text-foreground`). Secondary text is `text-muted` (`text-muted-foreground`): maroon in light, sage-cream in dark.
- **The primary button is `text` on `bg`**: navy in light, cream in dark (shadcn `primary`). One per view, for the thing the view is for.
- **`accent` means "act here"**: links, the focus ring (`ring`). Maroon in light, lavender in dark. It never means a problem.
- **Problems are `error`** (`destructive`): errors, broken limits, delete. Never `accent`.
- **Every coloured state also has text**: a word (_Critical_), a marker (`✓` `?` `✕`), or a short form (`3.5 Y`). **Dashed means unknown**, everywhere.
- The header band is `chrome-bg` / `chrome-text`. A picked choice card or pressed toggle is `selected` (`bg-selected`).

### Stars

Draw ratings with the `Stars` component only, as FM does: `star-gold`, `star-grey` and `star-hollow`, at `sm` 12px, `md` 14px, `16` 16px (the depth chart's position cards) or `lg` 20px. A star slider on a phone draws its stars at 24px (`star-24`), one per 44px target. Grey means youth scale in the current-ability column and headroom in the potential column. Every rating's short form is its accessible name.

### Positions

Positions are picked with `PositionsGrid`, FM's tactics-screen layout. The pitch's `SlotChip`s colour its four lines with `band-keeper`, `band-defence`, `band-midfield` and `band-attack`, and the code is always the text, so colour is never the only cue.

### Type

- **National Park** (`font-sans`) for body text and every control. **Domine** (`font-heading`) for headings only, at weight 600. **Nova Mono** (`font-mono`) for the AI import prompt and file-format examples only.
- Never set a control, a table cell, a slot code or a number in the serif.
- The scale is closed: `text-2xs` 10, `text-xs` 12, `text-sm` 13, `text-base` 14 (body), `text-md` 16, `text-lg` 20, `text-xl` 24, `text-2xl` 32. `text-2xl` once, on `/new` and empty states; `text-xl` screen titles; `text-lg` sections and dialogs; `text-md` panels.
- **Tabular figures wherever numbers line up** (`tabular-nums`).
- Body links are always underlined, in both themes.

### Space, size and shape

- A 4px grid (`space-1` to `space-7`, Tailwind's `1` to `12`) with a 2px step for dense tables. Page gutter 16px; dialogs 24px.
- Controls are 32px (`h-8`, the shadcn default size); inside table rows 24px (`size: "xs"`).
- Below 640px, every tap target is at least 44px: buttons, inputs, selects (and their clear ×), the date picker and its calendar's days, dropdown menu items (checkbox, radio and submenu items too), the positions grid's cells (72 by 44, 8px apart, narrower when the screen is; the base-position grid drops its empty columns, so three across), each rating star (drawn at 24px in a 44px target) and the Youth scale option (First team / Youth in Figma). In Figma these are the `· Phone` components (`Button · Phone`, `Input · Phone`, `Select · Phone`, `NationSelect · Phone`, `DatePicker · Phone`, `DropdownMenu · Phone`, `PositionsGrid · Phone`, `CurrentAbilityField · Phone`, `PotentialField · Phone`, `LimitField · Phone`, `Field · Phone`, `Change Row · Phone`). In code each control grows itself below `sm` (`max-sm:` classes, or `@media (width < 40rem)` in a component's own styles); there is no `size="phone"` prop, so a page never asks for the phone size. The shell header is the exception: its buttons stay 28px, as Figma draws them, and a 44px `::after` is their target.
- Radii are small: `rounded-sm` 3px, `rounded-md` and `rounded-lg` 6px (controls), `rounded-xl` 8px (cards). `rounded-full` is for the account button and status pills (`DepthBadge`) only.
- **Borders, not shadows.** Only a raised card (`shadow-raised`), floating things, and flags cast a shadow. In light mode a flag takes `shadow-flag`, so pale flags (England, Japan, Finland) keep their edge on `bg` and `card`. Dark mode has none: flags already read on navy.

### Focus and states

- Every control shows the `ring` (the accent) on `:focus-visible`.
- Grids, sliders, tab lists and the depth chart's pitch are **one Tab stop each**, moved with arrow keys. Formation tabs activate manually (`activationMode: "manual"`): Enter, Space or a click opens one, because opening a tab is a stored write.

### Motion and theme

- Almost none. Overlays fade; the theme switch turns its icon. Honour `prefers-reduced-motion`.
- Dark mode follows the OS; `data-theme` overrides it, in pure CSS.

## Iconography

Icons are `@lucide/svelte`, inside the components only (a select's chevron, a checkbox's tick, the theme switch), drawn through `Icon` by their Figma name: a new icon is a line in `Icon`'s map and a variant in Figma's Icon set. Status markers are icons too: `check` passes, `circle-question-mark` is a maybe, `x` is broken. A page doesn't add icons: meaning is carried by text glyphs that read in any font: `×` to clear, `+` to add, `▾` for a menu named for itself (_Save menu ▾_), `▸` for a disclosure, `·` as a separator, `…` for "opens something", a picker menu included (_Clubs…_). Flags come from `flag-icons` through `Nation`. There is no logo; the name is set in plain type.
