# fm-squad-planner

FM Squad Planner in one repo: npm workspaces, each with its own `CLAUDE.md`.

| Path                      | Package                                   |
| ------------------------- | ----------------------------------------- |
| `apps/client`             | the SvelteKit app, on Cloudflare          |
| `apps/server`             | the Hono API, on Cloud Run                |
| `apps/api-proxy`          | the Worker in front of the API            |
| `packages/shared`         | `@thoross/fm-squad-planner-shared`        |
| `packages/design-system`  | `@thoross/fm-squad-planner-design-system` |

The infra (`fm-squad-planner-infra`) stays in its own repo.

## Setup

Node 26.15.1 (`mise.toml`). Run `npm install` at the root, never in a package: there
is one lockfile. Its `prepare` script installs the commit hook and builds
shared, which the client and server import from its `dist/`. Rebuild shared
(`npm run build -w @thoross/fm-squad-planner-shared`) after changing it.

## Workspaces

The client and server use shared and the design system straight from
`packages/`, so a change there reaches them without a publish. npm links a
workspace only while the consumer's exact pin equals the package's version.
Bump a package's version and its consumers' pins in the same commit;
`npm run check:consumer-pins -w @thoross/fm-squad-planner-shared` checks
shared's two.

## Issues

Specs and tickets for every package, and for the infra repo, live in Shortcut
(the `fm-squad-planner` workspace), through the `shortcut` MCP server. They are
not GitHub Issues, not files in the Obsidian vault, and not `.scratch/`. This
overrides any skill that names `.scratch/`. Cite a ticket as `sc-123`. The
conventions, and where tickets from before Shortcut are, are in
`docs/agents/issue-tracker.md`.

The vault still holds the design note, the glossary and the wayfinder maps. Set
its path as `FM_VAULT` in `.claude/settings.local.json` (see the `.example`).

## Toolchain

[Vite+](https://viteplus.dev/guide/) (`vp`) runs dev, build and tests everywhere.
The root `vite.config.ts` holds the Oxfmt and Oxlint config for every package.
They cover `.ts` and `.js` only. Prettier formats `.svelte` files, the client
keeps ESLint, and `tsc` or `svelte-check` checks types. Each package's `lint`
and `format` scripts run the right set; from the root, `npm run lint`,
`npm run check` and `npm test` run them in every package.

Use `vp` from `node_modules/.bin` or an npm script. A bare `npx vp` fetches an
unrelated package of that name.

## Commits

**Conventional Commits, enforced.** `<type>[(scope)][!]: <description>`, subject
imperative and 72 characters or fewer, no trailing period. Use the package as
the scope (`client`, `server`, `shared`, `design-system`) when a change is in
one. `.vite-hooks/commit-msg` rejects anything else at commit time, and
`npm install` enables it. Do not pass `--no-verify`. It runs the same checks as
the infra repo's hook: change both or neither.

## CI

`.github/workflows/ci.yml` runs a package's jobs only when it changes, or what
it imports from another workspace does (`.github/scripts/changes.sh` has the
rules). The server, the API proxy and conformance run together, because a
release ships both apps and `ci-gate.mjs` refuses a commit that skipped one. Docs, `.claude/` and workflow edits alone run nothing. Its `gate` job
is the required check. Add any new job to the gate's `needs`, or a failure in
it won't block a merge.

`.github/workflows/server-deploy.yml` deploys the API: staging on a merge to
main, prod on a `server-v*` tag. The infra's WIF provider trusts only that
file name and the `staging` and `prod` Environments, so keep all three.

`.github/workflows/client-release.yml` deploys the client to prod on a
`client-v*` tag. It ships the tagged commit's `client-build` artifact, and
refuses unless that commit's `staging-smoke.yml` run is green. `client-gate.mjs`
finds the runs by workflow file, job and artifact name, so rename them together.

## Standards

When creating functions, prefer using arrow functions over function declarations.
