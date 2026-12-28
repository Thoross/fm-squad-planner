# FM Squad Planner API

The Hono and PostgreSQL API for
[FM Squad Planner](https://github.com/Thoross/fm-squad-planner-client).
It stores account saves, applies versioned squad and season edits, and handles
account operations. The API authenticates requests with Kinde and uses
PostgreSQL row-level security to scope access to each account.

## Local setup

Install [mise](https://mise.jdx.dev) and Docker with Compose. The repo pins
Node in the repo root's [mise.toml](../../mise.toml). Install from the repo
root; the shared validation package comes from its workspace.

```sh
mise install
npm ci
mise run db
```

`mise run db` starts PostgreSQL and PgBouncer, then migrates and seeds
`fmsp_dev` for the API and `fmsp` for database tests. Copy the corresponding
blocks from [.env.example](.env.example) into `.env.dev` and `.env.test`.
Set the Kinde values in `.env.dev` to use authenticated routes. The API
requires `DATABASE_URL` and verifies that its database role is subject to
[row-level security](docs/adr/0016-rls-roles-and-the-privileged-boundary.md).

To run the API with the app, use `npm run dev` at the repo root. It loads
`.env.dev` for both: the app's dev server sends `ORIGIN_SECRET` with each
request it forwards, and without it the API answers 404.

To run the API alone, from this folder:

```sh
set -a
. ./.env.dev
set +a
npm run dev
```

The server listens on `PORT`, which defaults to `8080`. Check the local
health endpoint at `http://localhost:8080/health`.

## Development commands

| Command             | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| `npm run build`     | Compile the API to `dist/`                                      |
| `npm run typecheck` | Check application and test types                                |
| `npm run lint`      | Check formatting with Oxfmt, then lint with Oxlint              |
| `npm run format`    | Format with Oxfmt                                               |
| `npx vitest run`    | Run the available tests once                                    |
| `mise run coverage` | Run the full suite with the local database and enforce coverage |
| `mise run link`     | Use the sibling shared-package checkout                         |
| `mise run unlink`   | Restore the published shared package                            |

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

### Deploying

`.github/workflows/server-deploy.yml` at the repo root follows
[ADR 0024 §3](docs/adr/0024-deploy-path-secrets-and-spend-cap.md). A merge to
main that touches the server or `apps/api-proxy` builds the image, migrates
staging and deploys `api-staging`, `sweep-staging` and the proxy Worker
`fmsp-api-staging`. To release, push a `server-v<version>` tag on
a commit staging has run: prod gets that same digest, after its own
migrations. The deploy first waits up to 20 minutes for the `CI` run on that
commit, and refuses if it fails, there is none, or it skipped a server, proxy
or conformance job. To retry a failure, re-run CI, then the deploy. To ship
anyway, put the reason in an annotated tag, as a trailer after the subject:

```sh
git tag -a server-v1.2.3 -m 'server-v1.2.3' -m 'Conformance-Override: <reason>'
```

Each deploy writes the process's secrets to its Secret Manager bundle, which
Cloud Run mounts at `/secrets/bundle.json`. `src/bundle.ts` lays it over the
environment at boot. Non-secret settings live in `deploy/<env>.env.yaml`.
