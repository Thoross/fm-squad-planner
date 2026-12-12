# ADR 0028 — The design system is a package the client installs

Status: Accepted
Date: 2026-11-20
Deciders: author + Claude Code session
Amends: ADR 0027 §2, §4 and §5 (where the primitives live, their local edits,
their tooling)
Related: ADR 0001 (the shared seam, published to GitHub Packages), ADR 0011 §4
(CI installs `@thoross/*` with `GITHUB_TOKEN`), ADR 0013 §5 (the flags build
check)

## Context

The tokens, the shadcn-svelte primitives (ADR 0027) and the domain components
(Stars, PositionsGrid, the one Select, NationSelect, DatePicker, the ability
fields, ThemeSwitch) were copied into their own private repo,
`Thoross/fm-squad-planner-design-system`. That repo also builds the Claude
Design mirror. The client kept its own copies, so the same source lived in two
places and every change had to be made twice.

## Decision

### 1. Published to GitHub Packages, like the shared package

`@thoross/fm-squad-planner-design-system` is published to GitHub Packages on a
`v*` tag, the same way `@thoross/fm-squad-planner-shared` is (ADR 0001). The
client pins an exact version. CI installs it with `GITHUB_TOKEN` (ADR 0011 §4),
so the package must grant this repo read access, as the shared package does.
The package's own CI and publish workflows need the same read access to the
shared package, because the components import its catalogue.

A git dependency was rejected because CI would need a PAT or deploy key to
clone a private repo. With GitHub Packages it needs no new credential.

### 2. It ships source, and the client compiles it

The package publishes `src/` as it is: `.svelte` components and `.ts`
modules, with no build step. The client's Vite and svelte-check compile and
type it like its own code. The package's `exports`:

- `.`: the domain components, `cn`, the helpers the app shares with the
  components (`describedBy`, `submitOnEnter`, `PITCH`, the rating text
  functions) and the `SelectOption`, `ErrorState` and `Rating` types.
- `./ui/<name>`: one shadcn-svelte primitive, imported as a namespace as
  before: `import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'`.
- `./styles.css`: Tailwind, the tokens, the shadcn bridge, the type scale and
  the dark variant. Its `@source './lib'` makes Tailwind scan the components,
  because Tailwind skips `node_modules` on its own. The client's `layout.css`
  is now a single import of it.

The package's internal `#lib/*` imports resolve inside the package, through
its own `imports` map. The client's `#lib` rule (CLAUDE.md) still covers the
client's own code. Design-system imports name the package.

The package is excluded from `optimizeDeps`: the flags module's
`import.meta.glob` is expanded only by Vite's own transform. Its `bits-ui`,
`tailwind-variants`, `cn` and `@internationalized/date` are pre-bundled
through it instead (ADR 0027 §5's reason still holds).

### 3. The domain helpers the components use live in the package

`ratings/display.ts`, `ratings/slider.ts`, `positions/pitch.ts`,
`nations/flags.ts`, `design-system/select-filter.ts`, `error-state.ts`,
`submit-on-enter.ts` and `theme.ts` moved with the components. The client
imports the few it needs from the package root rather than keeping copies.
Their specs moved with them.

### 4. The specs and the coverage threshold moved with the code

`specs/lib/design-system/**` (with `tokens.browser.spec.ts`), the rating,
pitch and flag specs (with ADR 0013 §5's build check) and the stylesheet spec
(the client's old `layout.browser.spec.ts`) now run in the package, in browser
mode, at 100% coverage, with the primitives excluded as before. The client's
coverage covers only `src/`, so the package no longer counts toward it. The
client's screen specs still render the real components.

### 5. What ADR 0027 now means in the client

- §2: `components.json`, the `shadcn-svelte` CLI and the vendored shadcn-svelte
  agent skill moved to the package. Components are added and updated there.
- §4: the local edits list applies to the package's copies.
- §5: the coverage exclusion and the ESLint override for `components/ui` are
  gone from the client, because it holds no primitives. The package's ESLint
  setup, when it has one, takes the override.
- §1, §3 and §6 are unchanged.

## Rejected

- **A git dependency.** It needs a credential for a private clone in CI, and
  there is no version to pin, only a commit.
- **Compiling with `svelte-package` into `dist/`.** It doesn't rewrite the
  `#lib/*` subpath imports, and the client compiles Svelte anyway.
- **Keeping the specs in the client, run against the package.** Coverage
  would no longer measure the code they test, and a component change would be
  tested only after publishing.

## Consequences

- A design-system change is made, tested and published in the package, then
  picked up here by bumping the pin.
- `npm install` here needs the same `read:packages` PAT as before. No new
  credential.
- Working on the package and an app screen together needs `npm link` (or
  `npm pack` and installing the tarball) until the change is published.
