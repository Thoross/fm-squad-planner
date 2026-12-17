# FM Squad Planner

FM Squad Planner is a local-first companion for Football Manager. Use it to see
where your squad is thin, plan the next transfer window, and track registration
and wages across seasons.

This repo holds the app, its API and the two packages they share, as npm
workspaces. The infrastructure lives in its own repo, `fm-squad-planner-infra`.

| Path                                                 | What it is                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| [`apps/client`](apps/client/README.md)               | The SvelteKit app, deployed to Cloudflare                                       |
| [`apps/server`](apps/server/README.md)               | The Hono and PostgreSQL API, deployed to Cloud Run                              |
| [`packages/shared`](packages/shared/README.md)       | `@thoross/fm-squad-planner-shared`: domain types, role catalogue and validators |
| [`packages/design-system`](packages/design-system/README.md) | `@thoross/fm-squad-planner-design-system`: tokens and Svelte components |

Each package's README covers its own commands and architecture.

Storybook for the design system is hosted at <https://design.fmsquad.app>,
behind Cloudflare Access (allowlisted emails only).

## Getting started

1. Install [mise](https://mise.jdx.dev) and run `mise install` for the Node
   version pinned in [mise.toml](mise.toml).
2. Run `npm install` at the repo root. Never run it inside a package, because
   the repo has a single lockfile. Its `prepare` script installs the commit hook
   and builds `packages/shared`, which the client and server import from its
   `dist/`.
3. Start the app with `npm run dev -w fm-squad-planner-client`.

The API also needs Docker. `mise run db` starts a local Postgres and PgBouncer,
then migrates and seeds the databases. See the
[server README](apps/server/README.md) for its environment files.

## Commands

From the root, these commands run in every workspace that defines them:

| Command         | What it does                           |
| --------------- | -------------------------------------- |
| `npm run lint`  | Check formatting and lint              |
| `npm run check` | Type-check                             |
| `npm test`      | Run the tests                          |

To run a script in one package, use `-w`, for example
`npm test -w @thoross/fm-squad-planner-shared`.

| mise task           | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| `mise run db`       | Start the local database, then migrate and seed it              |
| `mise run db-down`  | Remove the local database and its data                          |
| `mise run coverage` | Run every server spec with coverage against the local database  |

## Working across packages

The client and server use `packages/shared` and `packages/design-system`
straight from the workspace, so changes reach them without a publish. After
changing shared, rebuild it with `npm run build -w @thoross/fm-squad-planner-shared`.

npm links a workspace only while a consumer's exact version pin matches the
package's version. When you bump a package, update its consumers' pins in the
same commit.

## Toolchain

[Vite+](https://viteplus.dev/guide/) (`vp`) runs dev servers, builds and tests.
The root [vite.config.ts](vite.config.ts) configures Oxfmt and Oxlint for `.ts`
and `.js` in every package. Prettier formats `.svelte` files, and the client
also runs ESLint. Run `vp` through an npm script or from `node_modules/.bin`,
because a bare `npx vp` fetches an unrelated package.

## Contributing

Commit messages must follow
[Conventional Commits](https://www.conventionalcommits.org), and the commit hook
rejects any that don't. Use the package as the scope when a change touches one,
for example `fix(client): ...` or `feat(design-system): ...`.

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs a package's jobs
only when that package, a workspace it imports or a root file changes. The `gate`
job is the required check.
