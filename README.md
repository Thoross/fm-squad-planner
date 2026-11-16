# fm-squad-planner-client

The client half of FM Squad Planner — a squad-depth planning companion for
Football Manager. SvelteKit single-page app; the API is a separate deployment
in [`fm-squad-planner-server`](https://github.com/Thoross/fm-squad-planner-server).

Issues, specs and the wayfinder maps live outside this repo, in the Obsidian
vault at `$FM_VAULT`. See `CLAUDE.md`.

## Toolchain

Node is pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```sh
mise install && npm install
```

## Commands

| Command             | What it does                                            |
| ------------------- | ------------------------------------------------------- |
| `npm run dev`       | Dev server                                              |
| `npm run build`     | Static build into `build/` (SPA, `index.html` fallback) |
| `npm run preview`   | Serve the production build                              |
| `npm run check`     | `svelte-check` against `tsconfig.json`                  |
| `npm run lint`      | Prettier check + ESLint                                 |
| `npm run format`    | Prettier write                                          |
| `npm run test:unit` | Vitest — a node project and a browser-mode project      |
| `npm run test:e2e`  | Playwright against the production build                 |
| `npm test`          | Both of the above                                       |
| `mise run link`     | Use the sibling `fm-squad-planner-shared` checkout      |
| `mise run unlink`   | Go back to the published shared package                 |

Every test lives under `specs/`, at the path of the code it covers. Vitest runs
two projects there: `server` (node, `*.test.ts` / `*.spec.ts`) and `client`
(real Chromium, `*.svelte.spec.ts` via `vitest-browser-svelte`, and
`*.browser.spec.ts` for browser APIs without Svelte). Playwright matches
`specs/**/*.e2e.ts`.

## Required checks

Every pull request runs these workflows in `.github/workflows/`, and each must
pass to merge:

- **CI / Build** — `npm run build`, once. Its `build/` is what Playwright
  tests and what the preview and staging deploy ship.
- **CI / Lint, types and unit tests** — `npm run lint` (Prettier, ESLint and
  the architecture guardrails), `npm run check` and the Vitest `server` project.
- **CI / Browser tests** — the Vitest `client` project, then
  `npx playwright test` against that `build/` served by `wrangler dev`, in
  Playwright's Docker image.
- **Commit messages** (`commit-lint.yml`) — every commit and the PR title, as
  Conventional Commits.

Each PR also gets a local-mode preview: a `wrangler versions upload` of the
staging Worker, with its URL commented on the PR. PRs from forks get no preview,
because their runs cannot read the Cloudflare secrets. A merge to `main` deploys
`fmsp-client-staging`. Production waits for a `v*` tag, which is not built yet.

**Guardrails.** Two ESLint rules in `eslint-rules/` fail the build when the
architecture is broken: a file named `*.server.*` or under a `server/` folder
(SvelteKit's server-only detection is off under test, so this is the only
check), and IndexedDB access outside the local store (ADR 0003 §9). Their tests
run in the node project.

## The shared rules are a package

Validation lives in `@thoross/fm-squad-planner-shared` — Groups A and B, the
closed vocabularies, the entity types and the FM role catalogue — because the
API applies the same rules and a copy per repo would drift. See
`docs/adr/0001-shared-seam.md`.

It is **private, on GitHub Packages**, and **pinned exactly** (no `^`): the two
deployments install at different times, and a range would let the two halves
apply different rule sets. Installing it needs a classic PAT with
`read:packages` in your own `~/.npmrc`. CI needs none: the client builds in
GitHub Actions, which installs the package with its own `GITHUB_TOKEN` because
the package grants this repo read access, and Cloudflare only receives the
finished `build/`. See `docs/adr/0011-client-hosting.md`.

`mise run link` swaps in a sibling checkout for local iteration — run
`npm run watch` there, since the package ships compiled output — and
**`mise run unlink` before testing a deploy**, because a link is invisible and
is never committed.

## Shapes worth knowing

- **No `svelte.config.js`.** SvelteKit 3 config, including the adapter, lives in
  the `sveltekit()` plugin in `vite.config.ts`.
- **`#lib`, not `$lib`** — declared in `package.json`'s `imports`.
- **`$app/state`, not `$app/stores`**; `$app/env`, not `$app/environment`.
- **Dark mode** is a custom `dark:` variant in `src/routes/layout.css`: it
  follows the OS preference, and `data-theme="light"|"dark"` on `<html>`
  overrides it. No JavaScript, so no flash of the wrong theme.
