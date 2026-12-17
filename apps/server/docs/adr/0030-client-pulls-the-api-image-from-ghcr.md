# ADR 0030 — The client's CI pulls the API image from a GHCR mirror

Status: Accepted; superseded by ADR 0035
Date: 2026-11-14
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/48-client-ci-registry-access.md`
Builds on: ADR 0024 (one Artifact Registry repo in `us-west1`, build once and
promote the digest, $0 for legitimate use, no artifacts uploaded), ADR 0028
(WIF providers in the infra repo's `shared/` root), ADR 0029 (the dispatched
conformance run receives the digest as an input), client ADR 0020 §§2–4 (the
conformance job pulls the image staging runs, by digest, on every PR and on
each server staging deploy).
**Amends ADR 0024 §3 and client ADR 0020's *Consequences***: see *Amendments*.

> **Superseded by ADR 0035 (2026-12-17).** The client and server now share one
> repo, so CI builds the server image at the commit and runs the client's
> conformance against it. There is no GHCR mirror and no Read grant.

## Context

Client ADR 0020 needs the client's CI to pull the exact image staging runs, by
digest, on every PR and on every dispatched run. It assumed this would be a read
grant on Artifact Registry through workload identity federation, and ticket 48
was written to add that grant to ADR 0028.

Two facts, checked 2026-11-14, changed the answer:

- **Artifact Registry charges for these pulls.** GitHub's hosted runners are not
  in Google Cloud. Traffic "leaving a repository to a client that is not a Google
  product" is billed at Premium-tier internet rates, about $0.12/GiB in North
  America, and Artifact Registry has no free allowance for it (*Artifact
  Registry pricing*). ADR 0024 §4's "image pulls are free" holds only for
  same-region Google Cloud pulls, such as Cloud Run's. At about 100–250 MB per
  image, one pull per server merge and per client PR breaks ADR 0024's "$0 for
  legitimate use".
- **GitHub Container Registry (GHCR) pulls from Actions are free.** A download
  made by a workflow with `GITHUB_TOKEN` "does not count against the usage", and
  a private package can grant another repository the Read role through *Manage
  Actions access* (GitHub Packages docs). Storage is the binding limit: GitHub
  Free includes **500 MB**, "shared with GitHub Actions artifacts".

## Decision

### 1. The server mirrors each staging image to GHCR, keeping its digest

- In the merge-to-`main` workflow (ADR 0024 §3), after the staging deploy
  succeeds, a step copies the image to
  **`ghcr.io/thoross/fm-squad-planner-api`** with `crane copy`. It copies the
  manifest unchanged, so **the GHCR digest is the digest staging runs**.
- The same step **moves a `staging` tag** to that version.
- The package is **private** and linked to `fm-squad-planner-server`. The
  workflow pushes with its own `GITHUB_TOKEN` (`packages: write`), so this needs
  no new credential.
- The step runs before ADR 0029's dispatch, so the dispatched run always finds
  its digest in GHCR.
- **Artifact Registry stays the source of truth.** Cloud Run never pulls from
  GHCR, prod is still promoted from Artifact Registry by digest, and ADR 0024
  §4's cleanup policy is unchanged.

### 2. The client pulls with its own `GITHUB_TOKEN`

- The package grants **`fm-squad-planner-client` the Read role** under *Manage
  Actions access*. That is the client's only grant.
- The client's workflows log in to `ghcr.io` with their own `GITHUB_TOKEN`
  (`packages: read`). **The client has no WIF provider, no service account and
  no GCP access of any kind.** ADR 0028's `shared/` root gains nothing.
- **How the client learns the digest:**
  - a **dispatched run** (ADR 0029) uses its `digest` input;
  - **every other run**, PR runs included, resolves the `staging` tag to a digest
    once at the start of the job, then pulls and runs that digest.
- Granting Read is a **manual one-time setting** in the package's UI, made after
  the first push creates the package. It sits beside ADR 0029's GitHub App in
  the manual steps next to ADR 0028's bootstrap.
- **PRs from forks get no package access**, because a fork's `GITHUB_TOKEN`
  cannot read this private package. That is accepted for a single-author repo.

### 3. Retention: the two newest versions

- After the copy, the same step deletes every GHCR version except the **2 most
  recent**, using `actions/delete-package-versions` with
  `min-versions-to-keep: 2`. The newest is always `staging`. The one before it
  covers a client PR that resolved `staging` just before a merge moved it.
- Two images of about 100–250 MB each fit the 500 MB. ADR 0024 §2 uploads no
  Actions artifacts, so nothing else competes for the space.
- **If storage is ever exceeded, it fails rather than bills.** GitHub Free's
  spending limit defaults to $0, so the push is refused and the merge workflow
  goes red. That is the signal to shrink the image or keep one version.
- A client run whose digest has been deleted fails on the pull. Re-running it
  resolves the current `staging` tag.

## Alternatives rejected

- **Artifact Registry read access through WIF**, as ticket 48 first stated it.
  The grant is clean, but every pull from a GitHub runner is billed internet
  transfer. An Actions cache keyed by digest would cut it to one pull per server
  merge without making it $0, and it adds a WIF provider, a service account and
  an IAM binding for the client.
- **Pushing to GHCR in place of Artifact Registry.** Cloud Run pulls from
  Artifact Registry. A GHCR image would need a remote repository in front of it,
  for no gain.
- **Reading staging's digest from Cloud Run** for PR runs. That needs a GCP
  identity with `run.services.get`, which is the very grant this ADR avoids.
- **Building the server image from source in the client's CI.** It would not be
  the bytes staging runs, which is the point of client ADR 0020 §2.

## Amendments

- **ADR 0024 §3**, the merge to `main`: after the staging deploy, and before ADR
  0029's dispatch, the image is copied to GHCR with its digest, the `staging`
  tag is moved, and the GHCR versions are pruned to 2. §4's "image pulls are
  free" is limited to Google Cloud pulls in the same region. *Consequences*: the
  new build surface gains the copy-and-prune step and the package's Read grant.
- **ADR 0029** *Consequences*: the "PR runs still have to find staging's current
  digest another way" item is answered by §2: they resolve the `staging` tag.
- **Client ADR 0020**, *Consequences*: "Client CI needs read access to the
  server's image registry (Artifact Registry) — workload identity federation,
  not a key" now reads: the client pulls from the server's **GHCR mirror** with
  its own `GITHUB_TOKEN`, under a Read grant on the package. No long-lived key
  exists either way. Amended in the client repo in the same change.
- **ADR 0028** is **not** amended. Its "app repos' WIF providers" stays the
  server and infra repos only.

## Consequences

- **New build surface**: the copy, tag and prune step in the merge workflow; the
  package's Read grant to the client repo; the client's `ghcr.io` login and
  digest resolution.
- **The image now lives in two registries.** Only Artifact Registry is ever
  deployed from. GHCR is a read-only mirror for one consumer, and losing it
  costs only a re-run of the merge workflow.
- **The 500 MB is now partly spoken for.** A later decision to upload Actions
  artifacts in either repo must fit beside about 200–500 MB of images.
- **Nothing was provisioned.**
