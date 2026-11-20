# fm-squad-planner-design-system

FM Squad Planner's design system: the colour, type and spacing tokens, the
shadcn-svelte primitives pointed at them, and the domain components (stars,
the positions grid, the one select, nations, the date picker). It also builds
the mirror of all of it that Claude Design uses.

Moved out of `fm-squad-planner-client`, where the components were first
written (ADR 0027 there). The client installs it from GitHub Packages and pins
an exact version (client ADR 0028), so a change is made here, published, and
picked up by bumping that pin.

## Using it

The package ships its Svelte and TypeScript source, and the app compiles it.

```ts
import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
import { Select, Stars, type SelectOption } from '@thoross/fm-squad-planner-design-system'
```

```css
@import '@thoross/fm-squad-planner-design-system/styles.css';
```

An app keeps the package out of Vite's `optimizeDeps` (the flags are an
`import.meta.glob`), inlines it for node-environment Vitest specs, and serves
`flag-icons` from its own root `node_modules`, where npm hoists it.

## Layout

- `src/styles.css`: the stylesheet. Tailwind v4, the shadcn-svelte bridge
  (shadcn's colour names pointed at our tokens), the type scale and radii,
  and the dark-mode variant.
- `src/lib/design-system/tokens.css`: the tokens, light and dark.
- `src/lib/components/ui/`: the shadcn-svelte components, owned and edited
  here. `components.json` pins the `nova` style.
- `src/lib/design-system/`: the domain components.
- `src/lib/index.ts`: the package root. `./ui/<name>` exports each primitive
  on its own.
- `specs/`: the specs, in Vitest browser mode, at 100% coverage of
  everything but the primitives.
- `stories/`: Storybook stories, generated from `design-sync/examples.ts`.
- `design-sync/`: the Claude Design mirror. See its README.

## Commands

```bash
mise install            # Node 26
npm install             # needs a GitHub Packages token for @thoross/*
npm run storybook       # the components, in both themes
npm run check           # svelte-check
npm test                # the specs
npm run test:coverage   # the specs, failing below 100% coverage
npm run mirror          # build the Claude Design mirror into mirror/project
npm run mirror:check    # grade the mirror against Storybook
```

## Publishing

Bump `version` in `package.json`, merge, then push the tag `v<version>`.
`.github/workflows/publish.yml` runs the checks and the specs, then publishes.
The package's settings on GitHub must grant `fm-squad-planner-client` read
access, and this repo needs read access to `@thoross/fm-squad-planner-shared`.

Commits follow Conventional Commits; `.githooks/commit-msg` checks them.
