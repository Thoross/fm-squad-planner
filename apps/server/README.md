# FM Squad Planner API

The Hono and PostgreSQL API for
[FM Squad Planner](https://github.com/Thoross/fm-squad-planner-client).
It stores account saves, applies versioned squad and season edits, and handles
account operations. The API authenticates requests with Kinde and uses
PostgreSQL row-level security to scope access to each account.

## Local setup

Install [mise](https://mise.jdx.dev) and Docker with Compose. The repo pins
Node in [mise.toml](mise.toml). For the private shared validation package,
configure GitHub Packages authentication in your user-level `~/.npmrc` with
a classic GitHub personal access token that has `read:packages` and access
to the package.

```sh
mise install
npm ci
mise run setup
mise run db
```

`mise run db` starts PostgreSQL and PgBouncer, then migrates and seeds
`fmsp_dev` for the API and `fmsp` for database tests. Copy the corresponding
blocks from [.env.example](.env.example) into `.env.dev` and `.env.test`.
Set the Kinde values in `.env.dev` to use authenticated routes. The API
requires `DATABASE_URL` and verifies that its database role is subject to
[row-level security](docs/adr/0016-rls-roles-and-the-privileged-boundary.md).

```sh
set -a
. ./.env.dev
set +a
npm run dev
```

The server listens on `PORT`, which defaults to `8080`. Check the local
health endpoint at `http://localhost:8080/healthz`.

## Development commands

| Command                | What it does                                                    |
| ---------------------- | --------------------------------------------------------------- |
| `npm run build`        | Compile the API to `dist/`                                      |
| `npm run typecheck`    | Check application and test types                                |
| `npm run lint`         | Run ESLint                                                      |
| `npm run format:check` | Check formatting with Prettier                                  |
| `npx vitest run`       | Run the available tests once                                    |
| `mise run coverage`    | Run the full suite with the local database and enforce coverage |
| `mise run link`        | Use the sibling shared-package checkout                         |
| `mise run unlink`      | Restore the published shared package                            |

When linked, run `npm run watch` in the shared checkout to rebuild its
compiled output. Commit messages follow
[Conventional Commits](docs/agents/commit-conventions.md).

## Architecture and deployment

- [API endpoints](docs/adr/0009-api-endpoint-surface.md) describes the save,
  batch, and account API.
- [Conditional writes](docs/adr/0006-conditional-writes-versions-and-batch-idempotency.md)
  describes row versions and batch idempotency.
- [Cloud Run hosting](docs/adr/0004-api-as-a-container-on-cloud-run.md)
  describes the container deployment. The
  [infrastructure repo](https://github.com/Thoross/fm-squad-planner-infra)
  manages shared, staging, and production resources.
