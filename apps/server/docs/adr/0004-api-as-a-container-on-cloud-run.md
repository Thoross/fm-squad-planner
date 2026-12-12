# ADR 0004 — The API ships as a container on Cloud Run

Status: Accepted
Date: 2026-11-07
Deciders: author + session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/15-domain-layout.md` (reframed)

## Context

The map records the API as a Vercel deployment, paired with a second Vercel
project for the client. That was never argued for; it followed from the client
being a SvelteKit app and Vercel being to hand.

Two things changed it. ADR 0003 moves the database to Neon, so the deployment
platform no longer follows from the database vendor. And the constraint that
forced ADR 0003 — being subject to a vendor's project accounting — is worth
answering structurally rather than by moving to a more generous vendor. A
container is the answer: it runs on Cloud Run, Fly, Railway or a VPS, and no
platform's project quota can strand it again.

## Decision

**The API is built as a container image and deployed to Cloud Run. Secrets come
from Secret Manager, mounted by Cloud Run.**

Cloud Run's free tier covers 2M requests, 180,000 vCPU-seconds, 360,000 GiB-seconds
and 1 GB of North American egress per month — comfortably above a single-user
app's needs. The API talks to Neon over a pooled connection string; with Neon in
`aws-us-west-2` and Cloud Run in `us-west1`, both in Oregon, the cross-cloud hop
is single-digit milliseconds and the payloads are small JSON.

*Amended by ADR 0013*: the API's public hostnames are Cloudflare Worker proxies
in front of Cloud Run. The `run.app` URL is an upstream that only the Worker is
meant to call, and the API rejects requests that lack the Worker's origin secret.

### Secret Manager replaces the Vercel env-var story

Ticket 01 made Vercel environment variables the source of truth, pulled locally
into a gitignored `.env.local`. Cloud Run mounts Secret Manager secrets natively
as environment variables or files, which removes the `vercel env pull` step and
the footgun that forced a `.gitignore` patch in both repos.

The free allowance is **6 active secret versions, 10,000 access operations and 3
rotation notifications per month, per billing account** — and versions that are
merely disabled still count; only destroyed ones are free. Two consequences:
superseded versions must be destroyed rather than disabled, and if an unrelated
project shares the billing account it shares the allowance. That is the same
shape of coupling ADR 0003 rejected in Supabase, at smaller stakes; it is
accepted here only because the allowance is per billing account and a separate
billing account is available if it binds.

### Direct VPC egress, if a VPC is ever needed

Not needed for Neon, which is reached over the public internet. Recorded because
the alternative is expensive: a Serverless VPC Access connector is always-on VMs,
while Direct VPC egress bills egress only and scales to zero with the service.
If a private resource ever enters the picture, Direct VPC egress is the default.

## Deliberately not decided here

**Where the client is hosted.** The client is currently a static SPA
(`adapter-static`, `ssr = false`, `index.html` fallback), and for that shape a
container on Cloud Run is the wrong tool: a web server would burn vCPU-seconds
serving files a CDN serves for free, with a cold start in front of the user's
first page load and no edge caching until a global external load balancer and
Cloud CDN are added — a monthly cost far exceeding the hosting it fronts.

But the author is reconsidering the SPA because of the account-management and
admin sections, and if the client gains a server that reasoning inverts: a
server-rendered client is exactly what Cloud Run is for, and hosting both halves
the same way becomes the simpler answer rather than the wasteful one.

That decision therefore belongs to the client repo and waits on
`Client Issues/client-half/issues/13-spa-or-server-rendered.md`. This ADR commits
only the API, which is unaffected either way.

## Consequences

- **Ticket 15 (the domain layout for client, API and email) is reframed.** It can
  settle the API's domain now; the client's domain waits on the SPA decision.
- **The map's "two Vercel projects" note is superseded** for the API half.
- **Per-PR preview deployments are lost for the API.** Cloud Run has revisions and
  traffic splitting but no automatic preview URL per pull request. Given seven PRs
  merged across the two repos on the first day, this is a real workflow cost and
  may need building back in CI. Neon's 10 branches per project cover the database
  half of a preview environment.
- **New infrastructure surface**: a Dockerfile, Artifact Registry, Cloud Build or
  equivalent CI, a service account with the right roles, and Cloud Run service
  configuration. None of it exists yet.
- **Cold starts now sit in the request path twice** — Cloud Run's and Neon's
  scale-to-zero. Both are sub-second in the normal case, but the sign-in path is
  the one the design note already flagged as latency-sensitive, and this has not
  been measured.
  *Resolved by ADR 0011*: accepted at $0, mitigated by a `GET /v1/wake` the
  client fires early, revisited when anyone other than the author relies on it.
- **GCP has no hard spend cap**; budgets are alerts, not limits. A billing budget
  with alerts is a prerequisite of using the account at all, not an optimisation.
- **The cost figures here are partly from secondary sources.**
  `Server Issues/server-half/issues/17-gcp-and-neon-cost-verification.md` verifies
  them against a live billing report before anything is provisioned.

## Amended by

- **ADR 0023 (rate limiting)**: the service runs with `max-instances = 2` per
  environment, which bounds the API's in-memory rate-limit multiplier and its
  spend under abuse. `min-instances` stays 0.
- **ADR 0024 (deploy path, secrets and spend cap)**: ticket 17's corrections.
  The free allowances quoted are the request-based billing set. $0 holds only
  with cold starts accepted (ADR 0011). Artifact Registry is the binding
  allowance and needs a cleanup policy. Secret Manager versions count per
  replica location, so replication is automatic. It also corrects "GCP has no
  hard spend cap": Cloud Run takes a $5 spend cap. "Cloud Build or equivalent
  CI" becomes GitHub Actions with Workload Identity Federation. Secrets become
  four per-process bundles.
