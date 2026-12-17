# FM Squad Planner Design System

Shared Svelte components and styles for [FM Squad Planner](https://github.com/Thoross/fm-squad-planner-client).
The package provides design tokens, shadcn-svelte primitives, and Football
Manager components such as star ratings, the positions grid, and nation
selection. Storybook shows the components in both themes. It's hosted at
<https://design.fmsquad.app>, behind Cloudflare Access: only allowlisted emails
get in, by one-time PIN. CI deploys it on a merge to main that touches this
package.

The design home is the [FM Squad Planner Figma file](https://www.figma.com/design/cPo1Szvj3K2mjDllBpRfv3/FM-Squad-Planner):
its Components page and its `Color · Light` and `Color · Dark` variables
mirror this package's components and tokens. When you add or change a token or
a component here, make the same change in Figma.

The client uses it as an npm workspace, pinned to its exact version. See the
[client's design system ADR](https://github.com/Thoross/fm-squad-planner-client/blob/main/docs/adr/0028-design-system-package.md)
for the package boundary and upgrade workflow.

## Using it

Depend on it as a workspace, with an exact pin equal to its `version`.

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
- `design-sync/`: the component examples Storybook is generated from, the
  brand book (`conventions.md`) and component and token notes. See its
  [README](design-sync/README.md).

## Commands

```bash
mise install            # Node 26
npm ci                  # at the repo root
npx playwright install chromium  # first-time browser test setup
npm run storybook       # the components, in both themes
npm run check           # svelte-check
npm run lint            # Prettier check
npm test                # the specs
npm run test:coverage   # the specs, failing below 100% coverage
```

## Releasing

Bump `version` in `package.json` and the client's pin in one commit. Nothing is
published: the client picks up the workspace.

Commits follow Conventional Commits; the repo root's `.vite-hooks/commit-msg` checks them.
