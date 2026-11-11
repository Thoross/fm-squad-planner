# ADR 0013 — `api.<domain>` is a Cloudflare Worker that proxies to Cloud Run

Status: Accepted
Date: 2026-11-11
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/31-api-custom-domain-route.md`
Builds on: ADR 0004 (API on Cloud Run), ADR 0005 (domain layout), ADR 0011
(cold starts), and the findings in `docs/research/cloud-run-custom-domain.md`
(ticket 28).
**Amends ADR 0004 and ADR 0005**: see *Amendments*.

## Context

ADR 0005 puts the API on `api.<domain>` and `api.staging.<domain>`. The client
derives the API origin as `api.` + its own host and runs local mode only on any
other host, so both names are fixed. Ticket 28 found three $0 ways to serve them
from Cloud Run. An external load balancer works but is not $0 (about
$18.25/month per forwarding rule).

- **Cloud Run domain mapping.** No proxy code, and cookies pass through. But it
  is Preview, and Google calls it "not production-ready … not recommended for
  production services".
- **Firebase Hosting rewrite.** GA, but it strips every request cookie except
  one named `__session`, which breaks ADR 0005's `__Host-` rule and lets staging
  toss a cookie onto prod. It also imposes a 60-second timeout that includes the
  cold start, and it adds a second static host, on Google, for the API alone.
- **A Cloudflare Worker on a Custom Domain that `fetch()`es `run.app`.** GA,
  `__Host-` works, and the free tier stops with error 1027 rather than billing.
  Its listed costs were a second vendor, a second hop, and moving the domain's
  DNS to Cloudflare.

Client ADR 0011 then put the client on Cloudflare Workers static assets, which
needs an active Cloudflare zone. **The domain's DNS is on Cloudflare
regardless**, so the Worker's first and third costs are already paid.

## Decision

**Both API hostnames are served by a Cloudflare Worker, attached as a Workers
Custom Domain, which proxies to that environment's `run.app` URL.**

### One Worker, two deployments

The code is the same for both environments. It is deployed twice:
`api.<domain>` proxies to the prod Cloud Run service, and `api.staging.<domain>`
proxies to the staging service. Each deployment has its upstream URL as a
Wrangler environment variable and its own origin secret. Staging rehearses
prod's exact path: CORS, forwarded headers and cookie handling all behave the
same way. Each proxy is also pinned to its own upstream, which keeps the
environments apart at the proxy.

### The Worker is a dumb pipe

It does exactly four things:

1. Rewrites the request URL to the upstream `run.app` origin, keeping the path
   and query string.
2. **Overwrites** `X-Origin-Auth` with its secret, so a value supplied by the
   browser is never passed on.
3. Sets `X-Forwarded-Host` to the host the browser requested.
4. Fetches with `redirect: "manual"` and streams the response back unchanged:
   status, body, `Set-Cookie` and CORS headers. With `follow`, Cloudflare
   forwards `Cookie` and `Authorization` to the redirect target.

It does **not** do CORS, auth, caching or rate limiting. The API owns all of
these (ADR 0009, ADR 0011, ticket 06). A second place holding request policy
would be a second place to reason about. Edge rate limiting would also use up
the daily request budget either way.

The Worker lives in **the server repo**, in its own directory with a
`wrangler.toml`, and deploys with the API. It is the API's front door, and its
secret is paired with the API's. The client repo's Worker serves static assets
only.

### `run.app` is public, so the API checks that requests came through the Worker

Cloud Run cannot limit ingress to Cloudflare without a load balancer, so anyone
can call the `run.app` URL directly. The API therefore:

- requires `X-Origin-Auth` to match its secret, compared in constant time, and
  answers a bare `404` otherwise;
- exempts only the health-probe path. Cloud Run's probes hit the container
  directly, and ADR 0011's health check stays database-free;
- trusts `CF-Connecting-IP` as the client IP **only** on a request that passed
  the check. Otherwise a direct caller could forge it to get past per-IP rate
  limits.

The secret lives in Secret Manager for the API (ADR 0004) and as a Worker secret
for the proxy, with a separate value per environment. To rotate it without
downtime, the API accepts a current and a previous value.

## Alternatives rejected

- **Cloud Run domain mapping, in either environment.** Preview, and Google says
  not for production. Using it only for staging would test a different path from
  prod in the one environment that exists to rehearse prod.
- **Firebase Hosting.** Breaks `__Host-` and has a 60-second ceiling that
  includes the cold start. If ticket 06 goes fully bearer-only, the cookie
  objection disappears, but it still loses to the Worker on vendor count
  (Firebase is outside the Google Cloud terms) and on the timeout.
- **An external load balancer.** It would allow restricted ingress, which would
  remove the need for the shared secret, but it is not $0.
- **Cloud Run IAM (`--no-allow-unauthenticated`) instead of a shared secret.**
  The Worker would have to mint Google ID tokens, which means signing RS256 at
  the edge with a service-account key stored there. IAM also takes the
  `Authorization` header unless moved to `X-Serverless-Authorization`, and that
  header is the one bearer auth needs.
- **Accepting the bypass.** Cheap, but it silently breaks per-IP rate limiting.

## Amendments

- **ADR 0004, Decision.** The API's public hostnames are Cloudflare Worker
  proxies in front of Cloud Run, not Cloud Run itself. The `run.app` URL is an
  upstream that only the Worker is meant to call.
- **ADR 0005, Status.** Proposed becomes **Accepted**. Its `__Host-` rule
  stands as written: the Worker passes cookies through unchanged, and the
  browser judges the prefix against `api.<domain>`.
- **ADR 0005, consequence "The cookie option is open, conditionally".**
  Resolved: Cloud Run serves `api.<domain>` at $0 through the Worker, so every
  environment that carries real auth is same-site.

## Consequences

- **The decision holds whichever session model ticket 06 picks.** Fully
  bearer-only: the Worker is the most production-fit $0 route. An httpOnly
  refresh cookie: it is the only $0, production-fit route that keeps `__Host-`.
- **Cold starts are safe through the proxy.** Time spent waiting on `fetch()`
  does not count toward the Worker's CPU budget, and HTTP-triggered Workers have
  no wall-clock limit. So a slow Cloud Run plus Neon resume is not cut off, and
  ADR 0011's `GET /v1/wake` works unchanged.
- **A daily ceiling, which fails safe.** The Workers Free plan allows 100,000
  requests/day across the account. Proxied API calls count. The client's
  static-asset requests do not. Over the ceiling the API returns error 1027
  until the daily reset, and the client keeps working in local mode. Nothing is
  billed.
- **A second hop.** Browser → nearest Cloudflare location → `us-west1`. Not
  measured. Expected to be small next to the cold start ADR 0011 already
  accepts.
- **Ticket 28's open question about a mismatched `Host` is moot.** The Worker
  sends the request to `run.app`, so Cloud Run sees its own name.
- **New build surface:** the proxy's directory and `wrangler.toml`, a Cloudflare
  API token in the server repo's CI, the per-environment secrets, and the API's
  origin-check middleware. None of it exists yet.
- **Not done here:** choosing the domain's name, registering it, creating the
  Cloudflare zone, or writing DNS records. Those are build work.
