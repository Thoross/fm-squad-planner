# fm-squad-planner-api-proxy

The Cloudflare Worker in front of the API (server ADR 0013). It is a dumb
pipe: it rewrites to the Cloud Run `run.app` upstream keeping path and query,
overwrites `X-Origin-Auth` with `ORIGIN_SECRET`, sets `X-Forwarded-Host`, and
fetches with `redirect: "manual"`, returning the response unchanged. Keep it
that way: CORS, auth, caching and limits belong to the API.

## Config

`wrangler.jsonc`'s top level is staging (`fmsp-api-staging`); `env.prod` is
`fmsp-api`. Each sets its own `UPSTREAM`. It declares no routes or custom
domains, because OpenTofu in `fm-squad-planner-infra` owns them (server ADR
0028 §5). `ORIGIN_SECRET` is a Worker secret per environment, matching the
API's origin secret.

## Deploying

`.github/workflows/server-deploy.yml` deploys staging on a merge to main that
touches this package or the server, after the API, and uploads `ORIGIN_SECRET`
from the `staging` GitHub Environment with the code. Nothing deploys prod yet
(server ticket 21).

## Tests

`specs/` holds the unit tests. They stub the global `fetch` and import the
Worker by relative path (the package has no `@/` alias). `npm test`,
`npm run check` and `npm run lint` run here; CI's `api-proxy` job runs them
when anything under `apps/api-proxy/` changes.
