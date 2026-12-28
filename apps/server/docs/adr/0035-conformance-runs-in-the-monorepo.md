# ADR 0035 — In the monorepo, the client's conformance runs in the same CI, and prod waits on that CI run

Status: Accepted
Date: 2026-12-17
Deciders: author + implementation session
Ticket: `Server Issues/v1/issues/20-ghcr-mirror-and-conformance-dispatch.md`
(resolved as superseded), `Client Issues/v1/issues/31-remote-store-and-remote-conformance.md`,
`Server Issues/v1/issues/21-promote-to-prod-on-tag.md`
Builds on: ADR 0024 (the deploy path), client ADR 0020 (one `SaveStore`
conformance spec against the real API, required on every PR).
**Supersedes ADR 0030. Amends ADR 0024 §3, ADR 0029 §§1–3 and client ADR 0020
§§2 and 4**: see *Amendments*.

## Context

ADRs 0029 and 0030 were written when the client and the server were separate
repos. Actions' `GITHUB_TOKEN` cannot reach another repo, so the server mirrored
each staging image to GHCR for the client to pull (0030). It also started the
client's conformance run with a GitHub App and tracked it through a commit
status (0029). None of that was built.

The client, the server and `packages/shared` now live in one repo,
`fm-squad-planner`, with one CI workflow (`.github/workflows/ci.yml`). The
server image already builds there from the repo root (`server-image`), and
`.github/workflows/server-deploy.yml` deploys staging on a merge to `main` and
promotes the same digest to prod on a `server-v*` tag.

Two things follow:

- **Every cross-repo piece is now unnecessary.** One workflow can build the
  server image and run the client's conformance against it, with its own
  `GITHUB_TOKEN`. That removes the mirror, the App and the package grant.
- **The old design tested the wrong pair on a PR that changes both.** A client
  PR ran against staging's image, which doesn't yet have that PR's server
  changes. In one repo, a PR can change both sides of the API, and conformance
  should test them together.

## Decision

### 1. CI builds the server image at the commit and runs conformance against it

- A conformance job in `ci.yml` builds `apps/server/Dockerfile` from the repo
  root, as `server-image` does, and loads it into the runner instead of pushing
  it. It runs that image with **Postgres 18** and client ADR 0020's local test
  issuer, then runs the remote-store `SaveStore` conformance.
- It runs whenever the client, the server or shared changes
  (`.github/scripts/changes.sh`). It is in `gate`'s `needs`, so it is required
  to merge.
- It needs no registry, no credential beyond the workflow's own
  `GITHUB_TOKEN`, and no GCP access. The image is never stored, so it costs
  nothing against Artifact Registry or GHCR.

### 2. "The bytes staging runs" becomes "the commit staging runs"

- Client ADR 0020 §2 asked for the image staging runs, by digest. The image
  tested here is built from the same commit, Dockerfile and build context as the
  one `server-deploy.yml` builds and deploys. It is not the same bytes.
- This is accepted. There is one build path, its inputs are pinned (the
  lockfile and the Dockerfile's base image), and testing the PR's own server
  code is worth more than testing staging's older image.

### 3. Prod waits on the CI run for the tagged commit

- `server-deploy.yml`'s `server-v*` step, before prod migrations, finds the
  `CI` workflow's push run for the tag's commit on `main`. It uses its own
  `GITHUB_TOKEN` (`actions: read`) and acts on that run's state as ADR 0029 §3
  did on the client run:

| CI run on the commit | Prod step |
|---|---|
| `success` | proceeds |
| `queued` or `in_progress` | polls for up to **20 minutes**, then refuses |
| `failure`, `cancelled` or `timed_out` | refuses, naming the run URL |
| no run | refuses |

- `CI passed` covers every job that commit's changes ran. Any merge that
  touched the client, the server or shared ran conformance, under §1.
- *Amended 2026-12-27 (server v1 ticket 21):* a run can pass because it skipped
  the jobs its commit didn't touch, and so hide a failure in the merge before.
  The prod step therefore also refuses a passed run in which a server, API proxy
  or conformance job didn't run. A merge that touches the server or the proxy
  runs all of them, because a tag on it ships both.
- **ADR 0029 §4's override stays:** an annotated tag with a non-empty
  `Conformance-Override: <reason>` trailer skips only this check, and the reason
  goes into the job summary.
- A flaky run is re-run in Actions, and the prod step reads its latest attempt.
  There's no re-dispatch workflow, because nothing is dispatched.

## Alternatives rejected

- **Keep the GHCR mirror and test staging's exact bytes.** It needs the mirror,
  the 500 MB GHCR budget and a pull on every PR. It also tests a PR's client
  against a server that doesn't have the PR's server changes.
- **Run conformance inside `server-deploy.yml`, against the image it just
  built.** That would test staging's exact bytes, but only after the merge, and
  only for server changes. Client PRs would still need the CI job in §1, so it
  adds a second conformance run without replacing the first.
- **Pull staging's image from Artifact Registry in CI.** ADR 0030 rejected
  this, because GitHub's runners pay internet egress. That hasn't changed.

## Amendments

- **ADR 0030** is superseded in full: no GHCR mirror, no `staging` tag, no Read
  grant, no retention rule.
- **ADR 0029**: §1 (the `workflow_dispatch`), §2 (the GitHub App) and §3 (the
  `client-conformance` commit status) no longer apply. §3's gate table applies
  to the CI run on the tagged commit (§3 above). §4's override is unchanged.
- **ADR 0024 §3**: the merge to `main` gains no mirror or dispatch step. The
  tag is `server-v*`, not `v*`. Its check before prod migrations reads the CI
  run on the tagged commit.
- **Client ADR 0020**: §2's "the image staging runs, by digest" reads "the
  server image built from the same commit". §4 no longer applies: a server
  change runs conformance in its own PR and on its merge to `main`. The CI plan
  loses the "Server staging deploy (`workflow_dispatch`)" row, and the
  *Consequences* line on GHCR no longer applies.

## Consequences

- **Build surface:** the conformance job in `ci.yml`, its entry in
  `changes.sh` and in `gate`'s `needs`, and the CI-run check in
  `server-deploy.yml`'s tag path. The App, the mirror and the package grant are
  never built.
- **Every client, server or shared PR builds the server image**, which adds a
  few minutes. `server-image` already does this for server PRs, so the two jobs
  can share one build. *Built 2026-12-23 (client v1 ticket 31):* the
  `conformance` job replaces `server-image`, since it runs whenever that did.
- **The guarantee is weaker by one step.** A difference between two builds of
  the same commit would not be caught. Prod still ships only a digest staging
  has run (ADR 0024 §3).
- **Nothing was provisioned.**
