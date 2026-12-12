# FM Squad Planner

FM Squad Planner is a local-first companion for Football Manager. Use it to see
where your squad is thin, plan the next transfer window, and track registration
and wages across seasons.

- Build a depth chart for your formation using players you add or import from
  Football Manager.
- Review squad statistics and check your squad against registration limits.
- Plan arrivals and departures, and track your wage bill against the season's
  budget.
- Manage a single club or a journeyman career, with the option to undo the most
  recent season advance.

The app keeps one save per browser in IndexedDB and works without an account.
Export your save as JSON to back it up or move it to another browser.

## Getting started

1. Install [mise](https://mise.jdx.dev) and run `mise install` to install the
   Node version pinned in [mise.toml](mise.toml).
2. Configure authentication for GitHub Packages in your user-level `~/.npmrc`.
   The repo already configures the `@thoross` registry. Use a classic GitHub
   personal access token with `read:packages` and access to the private packages.
3. From this repo, run:

   ```sh
   npm ci
   npm run dev
   ```

## Development commands

| Command                      | What it does                                              |
| ---------------------------- | --------------------------------------------------------- |
| `npm run dev`                | Start the Vite development server                         |
| `npm run build`              | Build the static app into `build/`                        |
| `npm run preview`            | Serve the production build locally                        |
| `npm run check`              | Generate SvelteKit types and run `svelte-check`           |
| `npm run lint`               | Check formatting and run ESLint                           |
| `npm run format`             | Format the repo with Prettier                             |
| `npm run test:unit -- --run` | Run the Node and Chromium Vitest projects once            |
| `npm run test:e2e`           | Install Playwright browsers and test the production build |
| `npm test`                   | Run Vitest and Playwright                                 |
| `npm run check:dead-code`    | Generate the jscpd dashboard                              |

Tests live under [specs/](specs/) and mirror the code they cover. Vitest's
`server` project runs `*.test.ts` and `*.spec.ts` in Node. The `client` project
runs `*.svelte.spec.ts` and `*.browser.spec.ts` in Chromium. Run
`npx playwright install chromium` before running the browser project for the
first time. Playwright end-to-end journeys match `specs/**/*.e2e.ts`.

The dashboard command requires jscpd 5.4.3 on `PATH` and writes
`report/jscpd/jscpd-dashboard.html`. It scans a temporary copy of `src` with
TypeScript paths derived from the package's imports so jscpd can follow
`#lib/*` from SvelteKit routes. The dead-code list excludes known Svelte false
positives by file and symbol. The upstream health score still uses the raw
scan. Check new Svelte findings against their template bindings and event
handlers before removing them.

## Shared packages

- [Shared validation](https://github.com/Thoross/fm-squad-planner-shared) contains
  entity types, validation rules, and the Football Manager role catalogue
  used by the client and API. See [ADR 0001](docs/adr/0001-shared-seam.md).
- The design system provides shared UI primitives and styles. See
  [ADR 0028](docs/adr/0028-design-system-package.md).

The client pins both packages to exact versions. GitHub Actions installs them
with its own `GITHUB_TOKEN`. Cloudflare receives the finished build.

To develop against sibling checkouts of `fm-squad-planner-shared` and
`fm-squad-planner-design-system`, run `mise run link`. Run `npm run watch` in
the shared validation checkout to rebuild its compiled output as you edit.
The design system ships source. Run `mise run unlink` to restore the published
versions before verifying a deploy.

## Continuous integration and deployment

Pull requests run lint, type checks, Node unit tests, both Vitest projects with
coverage, and Playwright journeys. The browser job serves the same static
`build/` artifact used for deployment through `wrangler dev`. A separate
workflow checks commit messages and the PR title against Conventional Commits.

Pull requests from branches in this repository get a Cloudflare Worker preview.
Merges to `main` deploy `fmsp-client-staging`. See the
[CI workflow](.github/workflows/ci.yml) and
[hosting ADR](docs/adr/0011-client-hosting.md).

## Architecture

- The client is a [static SvelteKit SPA](docs/adr/0008-static-spa-rendering-model.md)
  with an `index.html` fallback. The separate API lives in
  [fm-squad-planner-server](https://github.com/Thoross/fm-squad-planner-server).
- SvelteKit configuration lives in [vite.config.ts](vite.config.ts). The
  `#lib/*` alias is declared in [package.json](package.json). Use `$app/state`
  for app state and `$app/env` for environment flags.
- The [ESLint guardrails](eslint-rules/) enforce server-only import boundaries
  and keep IndexedDB access in the [local store](docs/adr/0003-local-storage-mechanism.md).
- The `dark:` variant in [layout.css](src/routes/layout.css) follows the OS
  preference. The `data-theme` attribute on `<html>` can override it.

Issues, specs, and wayfinder maps live in the Obsidian vault at `$FM_VAULT`.
See [CLAUDE.md](CLAUDE.md) for the project workflow.
