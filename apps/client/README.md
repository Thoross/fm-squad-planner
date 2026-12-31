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
2. Run `npm ci` at the repo root, then `npm run dev` in this folder.

## Development commands

| Command                        | What it does                                              |
| ------------------------------ | --------------------------------------------------------- |
| `npm run dev`                  | Start the Vite development server                         |
| `npm run build`                | Build the static app into `build/`                        |
| `npm run preview`              | Serve the production build locally                        |
| `npm run check`                | Generate SvelteKit types and run `svelte-check`           |
| `npm run lint`                 | Check formatting and run ESLint                           |
| `npm run format`               | Format the repo with Prettier                             |
| `npm run test:unit -- --run`   | Run the Node and Chromium Vitest projects once            |
| `npm run test:e2e`             | Install Playwright browsers and test the production build |
| `npm run stack`                | Build and start the real API in Docker, for the next two  |
| `npm run test:conformance`     | Run the storage spec against that API                     |
| `npm run test:e2e:conformance` | Run the signed-in journeys against that API               |
| `npm run test:smoke`           | Run the real-Kinde journey against deployed staging       |
| `npm run stack:down`           | Remove the API and its data                               |
| `npm test`                     | Run Vitest and Playwright                                 |
| `npm run check:dead-code`      | Generate the jscpd dashboard                              |

Tests live under [specs/](specs/) and mirror the code they cover. Vitest's
`server` project runs `*.test.ts` and `*.spec.ts` in Node. The `client` project
runs `*.svelte.spec.ts` and `*.browser.spec.ts` in Chromium. Run
`npx playwright install chromium` before running the browser project for the
first time. Playwright end-to-end journeys match `specs/**/*.e2e.ts`. The remote
store's `*.conformance.spec.ts` and the signed-in `*.conformance.e2e.ts`
journeys need the API from `npm run stack`, so `npm test` leaves them out. The
journeys build the app into `build-seam/`, with the token seam in place of
Kinde. Never deploy that build.

The dashboard command writes `report/jscpd/jscpd-dashboard.html`. The
[root README](../../README.md#commands) covers its requirements and limits.

## Shared packages

- [Shared validation](../../packages/shared) contains
  entity types, validation rules, and the Football Manager role catalogue
  used by the client and API. See [ADR 0001](docs/adr/0001-shared-seam.md).
- The design system provides shared UI primitives and styles. See
  [ADR 0028](docs/adr/0028-design-system-package.md).

Both are workspaces in this repo (`packages/shared` and
`packages/design-system`), which the client pins to their exact versions.
`npm install` at the repo root links them. Run `npm run watch` in
`packages/shared` to rebuild its compiled output as you edit. The design
system ships source.

## Continuous integration and deployment

Pull requests run lint, type checks, Node unit tests, both Vitest projects with
coverage, and Playwright journeys. The browser job serves the same static
`build/` artifact used for deployment through `wrangler dev`. A conformance job
builds the server image and runs the storage spec and the signed-in journeys
against it. A separate
workflow checks commit messages and the PR title against Conventional Commits.

Pull requests from branches in this repository get a Cloudflare Worker preview.
Merges to `main` deploy `fmsp-client-staging`. See the
[CI workflow](../../.github/workflows/ci.yml) and
[hosting ADR](docs/adr/0011-client-hosting.md).

After a merge deploys anything to staging, the
[Staging smoke](../../.github/workflows/staging-smoke.yml) signs a new user up
there, through the real Kinde, and deletes them. A red smoke blocks a release,
not a merge.

To release to production, tag a commit on `main` whose merge deployed the client:

```sh
git tag -a client-v1.2.3 -m 'client-v1.2.3' <commit>
git push origin client-v1.2.3
```

The [Client release](../../.github/workflows/client-release.yml) ships the build
staging got for that commit. It refuses the tag if the commit's smoke isn't
green, or if the build is more than 90 days old. Once a newer client is on
staging, an older commit's smoke can't be re-run, so tag the newer commit.

If Kinde or Resend is down, an annotated tag can skip the smoke check with a
trailer, whose reason goes into the job summary:

```sh
git tag -a client-v1.2.3 -m 'client-v1.2.3' -m 'Smoke-Override: Resend is down' <commit>
```

## Architecture

- The client is a [static SvelteKit SPA](docs/adr/0008-static-spa-rendering-model.md)
  with an `index.html` fallback. The separate API lives in
  [apps/server](../server).
- SvelteKit configuration lives in [vite.config.ts](vite.config.ts). The
  `#lib/*` alias is declared in [package.json](package.json). Use `$app/state`
  for app state and `$app/env` for environment flags.
- The [ESLint guardrails](eslint-rules/) enforce server-only import boundaries
  and keep IndexedDB access in the [local store](docs/adr/0003-local-storage-mechanism.md).
- The `dark:` variant in [layout.css](src/routes/layout.css) follows the OS
  preference. The `data-theme` attribute on `<html>` can override it.

Issues and specs live in [Shortcut](https://app.shortcut.com/fm-squad-planner).
Wayfinder maps live in the Obsidian vault at `$FM_VAULT`.
See [CLAUDE.md](CLAUDE.md) for the project workflow.
