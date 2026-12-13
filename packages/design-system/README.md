# FM Squad Planner Design System

Shared Svelte components and styles for [FM Squad Planner](https://github.com/Thoross/fm-squad-planner-client).
The package provides design tokens, shadcn-svelte primitives, and Football
Manager components such as star ratings, the positions grid, and nation
selection. Storybook shows the components in both themes, and the Claude
Design mirror exposes the same examples to designers.

The client pins an exact version from GitHub Packages. See the
[client's design system ADR](https://github.com/Thoross/fm-squad-planner-client/blob/main/docs/adr/0028-design-system-package.md)
for the package boundary and upgrade workflow.

## Using it

Install the version pinned by the app from GitHub Packages. The
`@thoross` scope uses `https://npm.pkg.github.com`. Local installs need a
classic GitHub personal access token with `read:packages` in your user-level
`~/.npmrc` and access to the private package.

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
- `specs/`: Vitest specs in Chromium and Node. The coverage check excludes
  the vendor primitives.
- `stories/`: Storybook stories, generated from `design-sync/examples.ts`.
- `design-sync/`: the Claude Design mirror. See the [mirror README](design-sync/README.md).

## Commands

```bash
mise install            # Node 26
npm ci                  # needs GitHub Packages access for @thoross/*
npx playwright install chromium  # first-time browser test setup
npm run storybook       # the components, in both themes
npm run check           # svelte-check
npm run lint            # Prettier check
npm test                # the specs
npm run test:coverage   # the specs, failing below 100% coverage
npm run mirror          # build the Claude Design mirror into mirror/project
npm run mirror:check    # grade the mirror against Storybook
```

## Publishing

Bump `version` in `package.json` and the client's pin, merge, then push the
tag `design-system/v<version>`. `.github/workflows/publish-design-system.yml`
at the repo root runs the checks and the specs, then publishes. The client uses
the workspace, so publishing only matters to anything outside this repo.

Commits follow Conventional Commits; the repo root's `.vite-hooks/commit-msg` checks them.
