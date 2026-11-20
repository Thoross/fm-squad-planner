# fm-squad-planner-design-system

FM Squad Planner's design system: the colour, type and spacing tokens, the
shadcn-svelte primitives pointed at them, and the domain components (stars,
the positions grid, the one select, nations, the date picker). It also builds
the mirror of all of it that Claude Design uses.

Moved out of `fm-squad-planner-client`, where the components were first
written (ADR 0027 there). The client doesn't depend on this package yet; until
it does, a change made in one must be made in the other.

## Layout

- `src/styles.css`: the stylesheet. Tailwind v4, the shadcn-svelte bridge
  (shadcn's colour names pointed at our tokens), the type scale and radii,
  and the dark-mode variant.
- `src/lib/design-system/tokens.css`: the tokens, light and dark.
- `src/lib/components/ui/`: the shadcn-svelte components, owned and edited
  here. `components.json` pins the `nova` style.
- `src/lib/design-system/`: the domain components.
- `src/lib/index.ts`: everything the package exports.
- `stories/`: Storybook stories, generated from `design-sync/examples.ts`.
- `design-sync/`: the Claude Design mirror. See its README.

## Commands

```bash
mise install            # Node 26
npm install             # needs a GitHub Packages token for @thoross/*
npm run storybook       # the components, in both themes
npm run check           # svelte-check
npm run mirror          # build the Claude Design mirror into mirror/project
npm run mirror:check    # grade the mirror against Storybook
```

Commits follow Conventional Commits; `.githooks/commit-msg` checks them.
