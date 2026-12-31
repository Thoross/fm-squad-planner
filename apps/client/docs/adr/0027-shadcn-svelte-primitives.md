# ADR 0027 — shadcn-svelte for the primitives, the one select stays hand-rolled

Status: Accepted
Date: 2026-11-16
Deciders: author + Claude Code session
Related: ADR 0005 (the one select, hand-rolled), ADR 0015 (the positions
control), ADR 0003 §9 (UI preferences may use browser storage), client ticket
03 (the design tokens), spec story 172 (the theme override)

## Context

The design system so far is the colour, type and spacing tokens in
`tokens.css` and `layout.css`, the star components, and hand-styled native
controls on each screen. Every new screen restyles buttons, inputs, radio
cards, alerts and menus from scratch. The author asked to build on
shadcn-svelte wherever it fits.

shadcn-svelte is not a dependency in the usual sense. Its CLI copies each
component's source into the repo, built on `bits-ui` for behaviour and
Tailwind for styling, and the project owns that source from then on.

ADR 0005 rejected `bits-ui`'s Combobox for the one select, because on Tab it
closes and selects nothing. Keyboard consistency is one of the product's four
goals, so that reason still holds.

## Decision

> **Amended 2026-11-20 (ADR 0028):** the primitives, the tokens and the
> domain components now live in `@thoross/fm-squad-planner-design-system`,
> which the client installs. §2's `components.json` and CLI, §4's local edits
> and §5's coverage and ESLint carve-outs moved to that package. The client
> imports `…/ui/<name>` and the package root instead of `#lib/components/ui`
> and `#lib/design-system`.

### 1. shadcn-svelte for primitives; the one select stays hand-rolled

Buttons, inputs, labels, fields, cards, radio groups, toggle groups, alerts,
alert dialogs, dropdown menus, popovers, calendars, spinners, separators and
empty states come from shadcn-svelte. Dates are picked with
`design-system/DatePicker.svelte`, a Popover and Calendar over an ISO date
string, as in shadcn's date-picker example. **ADR 0005 stands**: the one select is still written in-house,
and so is the positions control (ADR 0015). Nothing that needs Tab to commit
uses a `bits-ui` combobox.

> **Amended 2026-11-17 (client ticket 09):** dialogs and accordions come
> from shadcn-svelte too; *Add player* is the first of each. A contract expiry
> is picked with the DatePicker like any other date, which now also takes no
> date (`null`, shown as *Pick a date*) for an optional one.
>
> **Amended 2026-11-17 (client ticket 17):** checkboxes come from
> shadcn-svelte too; season settings' five *who counts* toggles are the
> first (its role is in §6).
>
> **Amended 2026-12-17 (figma alignment ticket 02):** switches come from
> shadcn-svelte too; the player dialog's *Youth scale* is the first (its role
> is in §6).
>
> **Amended 2026-12-17 (figma alignment ticket 03):** progress bars come from
> shadcn-svelte too. Budget's share-of-the-bill bar and its wage-budget meter
> are one `ui/progress`: the meter is `size="lg"`, and over budget it takes
> `tone="destructive"`. It is not a second component, because the two differ
> only in height and fill colour.
>
> **Amended 2026-12-19 (fe gaps ticket 15):** input groups come from
> shadcn-svelte too. The client's money inputs are its `MoneyInput`, which
> puts the save's currency symbol in a leading addon (and `p/w` in a trailing
> one where the period is fixed). Our copy grows to 44px on phones with the
> Input, and its addon text is regular weight, as Figma draws it.

### 2. Where it lives and how it's imported

- `components.json` at the root. Style `nova` (compact: 32px controls, small
  radii, thin edges, which fits the dense squad view), icons from
  `@lucide/svelte`.
- Components in `src/lib/components/ui/<name>/`, imported through the
  `#lib/*` subpath import with `.ts`, like the rest of `src/lib`. The CLI
  writes `#lib/…/index.js`. After each `add`, rewrite those imports to `.ts`.
- The CLI is pinned (`npx shadcn-svelte@1.8.1`), not `@latest`.
- `init`'s CSS step was done by hand (§3). `layout.css` imports
  `tw-animate-css` and `shadcn-svelte/tailwind.css`, whose `data-checked:` /
  `data-open:` variants match bits-ui's `data-state`. Its preset fonts (Geist)
  are not used. The type families stay Domine, National Park and Nova Mono.

### 3. The palette stays the source: shadcn's names point at our tokens

`layout.css` maps each Tailwind colour the components use (`--color-primary`,
`--color-muted-foreground`, `--color-input`, …) to a token in `tokens.css`,
inside `@theme inline`. Both themes follow, and the contrast specs keep
guarding the real values. shadcn's own `--accent` and `--border` mean
something different from ours, so they are mapped only as Tailwind colours,
never redefined as raw variables. Two raw variables the components read
directly, `--foreground` and `--secondary`, are aliased.

Notable choices:
- `primary` is `--text`: a navy button in light mode, a cream one in dark.
- `input` is the lavender `--border-strong`.
- `ring` is `--accent`.
- `selected` is a new colour for picked choice cards.

The radius scale gains `lg` (6px) and `xl` (8px), the radii the components use
for controls and cards.

### 4. Local edits to the vendored source

We own the source, so a component is edited where the palette needs it, and
the edit is listed here so an `update` doesn't silently revert it:

- `card/card.svelte`: a lavender `ring-input` edge and the `--shadow-raised`
  shadow, instead of `ring-foreground/10`.
- `field/field-label.svelte`: a picked choice card fills with `bg-selected`
  and a `border-primary` edge in both themes. shadcn's `primary/5` lightens a
  picked card in dark mode, and the author wants it darker.
- `toggle/toggle.svelte`: a pressed toggle fills with `bg-selected`, not
  `bg-muted`, which barely differs from a card.
- `switch/switch.svelte`: the default track is 18px tall, not 18.4px, and an
  off track is `bg-input` in dark mode too, not `bg-input/80`, to match
  Figma's Switch.
- `progress/progress.svelte`: added `size` (`default` 4px, `lg` 8px) and
  `tone` (`default`, `destructive`) props, set as `data-size` and `data-tone`.
  It also clamps `value` to `0…max`, so an over-budget meter is full rather
  than an invalid `translateX(--5%)`, and `aria-valuenow` stays within
  `aria-valuemax`. A caller showing the real percentage passes it as
  `aria-valuetext`.
- `dialog/dialog-content.svelte`: the 1rem margin each side is the width,
  `w-[calc(100%_-_2rem)]`, not `w-full max-w-[calc(100%_-_2rem)]`. A caller's
  `sm:max-w-5xl` replaced that max-width, so a wide dialog touched the screen's
  edges from 640px to 1024px (fe gaps ticket 16).
- `button/button.svelte`, the `destructive` variant: the label is
  `--pill-error-text` and the dark tint is 12%, as in Figma. Hover keeps the
  resting tint and shows a `border-destructive` edge, because a stronger tint
  takes the label below 4.5:1. `focus-visible:hover:border-destructive` keeps
  that edge while the button has keyboard focus (sc-208).
- `dialog/dialog-footer.svelte` and `alert-dialog/alert-dialog-footer.svelte`:
  no `bg-muted/50`, as in Figma. It took the light destructive label below
  4.5:1 (sc-208).
- Phone sizes (figma-alignment 05): below `sm` every tap target is 44px.
  `button/button.svelte` has `max-sm:min-h-11` in its base and
  `max-sm:min-w-11` on the four icon sizes; `input/input.svelte` has
  `max-sm:h-11` on both branches; `calendar/calendar.svelte` sets
  `max-sm:[--cell-size:--spacing(11)]`. In `dropdown-menu/`, the `-item`,
  `-checkbox-item`, `-radio-item` and `-sub-trigger` files have
  `max-sm:min-h-11` (fe gaps ticket 19).

`shadcn-svelte update` (or `add --overwrite` on a dependent component) can
overwrite these files. Re-apply this list afterwards.

### 5. Tooling

- `src/lib/components/ui/` is excluded from the 100% coverage threshold. It is
  vendored and tested upstream. Our code that uses it stays covered by our
  specs.
- ESLint's `svelte/no-navigation-without-resolve` is off for that folder,
  because Button renders `<a {href}>` for whatever its caller passes, and
  callers resolve their own.
- `bits-ui`, `tailwind-variants` and `cn` are pre-bundled in `optimizeDeps`.
  Otherwise Vite finds them mid-run and reloads the browser-mode test page.
- The shadcn-svelte agent skill is vendored in `.claude/skills/shadcn-svelte`
  (pinned in `skills-lock.json`) and kept out of Prettier and ESLint.

### 6. Roles change with the primitives

- Radio and toggle groups render `role="radio"` buttons with `aria-checked`,
  not native inputs.
- The save menu's entries are `menuitem`s.
- The outdated overlay is an `alertdialog` with `aria-modal`. It ignores
  Escape and outside clicks, as ADR 0003 §4 requires.

- A checkbox is a `role="checkbox"` button with `aria-checked`, not a
  native input (amended 2026-11-17, client ticket 17).
- A switch is a `role="switch"` button with `aria-checked`, not a native
  input (amended 2026-12-17, figma alignment ticket 02).
- A progress bar is a `role="progressbar"` element with `aria-valuenow`
  (amended 2026-12-17, figma alignment ticket 03).

Specs query by these roles.

## Rejected

- **Adopting shadcn's variables as the palette.** That would retire the token
  names and move the contrast specs. The palette was chosen and tuned for
  contrast (ticket 03, ADR 0016 §7.3), so it stays the source.
- **shadcn's Combobox for the one select.** ADR 0005 §1 still applies.
- **Keeping the hand-styled native controls.** Each screen would keep
  restyling the same handful of controls.

## Consequences

- New screens compose these primitives before writing custom markup.
- Custom styling on screens shrinks to layout and the few looks the
  primitives don't have, such as setup's numbered section headings.
- Upgrading a component is a reviewed diff, not a version bump. §4 lists what
  to re-apply.
