The one select (ADR 0005) is written in-house, not taken from shadcn-svelte, because bits-ui's combobox closes on Tab and selects nothing. Every pick from a list (players, positions, roles, nations, enums) uses it; never a native `<select>`.

- Props: `id`, `label`, `options` (`{ key, label, detail?, search?, disabled? }`), `value` (an option's `key` or `null`), `required`, `hideLabel`, `placeholder`.
- Typing narrows the options across label, detail and search, ignoring accents (`ode` finds Ødegaard). Tab commits the highlighted option.
- `detail` is shown dimmed beside the label: a player's positions, a nation's short form.
- `NationSelect` is this select over every nation, with flags.
