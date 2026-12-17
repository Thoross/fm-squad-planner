# ADR 0029 — The staging deploy re-runs the client's conformance, and prod waits on it

Status: Accepted
Date: 2026-11-14
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/47-staging-deploy-dispatches-client-conformance.md`
Builds on: ADR 0024 (the deploy path: merge to `main` deploys staging, a `v*`
tag promotes the staging digest to prod), ADR 0028 (OpenTofu, the bootstrap),
client ADR 0020 §4 (the client's `SaveStore` conformance re-runs on each server
staging deploy, and prod waits on it).
**Amends ADR 0024 §3 and client ADR 0020 §4**: see *Amendments*.

## Context

Client ADR 0020 §4 settled the gate itself. After this repo deploys to staging,
the client runs its `SaveStore` conformance on `main` against the new image
digest, and this repo's tag-to-prod step refuses while that run is red. It left
open which credential reaches the other repo, how the prod step finds the right
run, and whether a red run can be bypassed. Actions' own `GITHUB_TOKEN` cannot
reach another repo.

Two facts from GitHub's REST docs (checked 2026-11-14) shaped the answer:

- `POST /repos/{owner}/{repo}/dispatches` (`repository_dispatch`) needs
  **Contents: write** on the target repo. A credential that can send it can push
  code to the client repo.
- `POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches`
  (`workflow_dispatch`) needs only **Actions: write**. Its `200` response
  carries the new run's `workflow_run_id`, `run_url` and `html_url`.

## Decision

### 1. The trigger is `workflow_dispatch`, not `repository_dispatch`

- After the staging deploy in the merge-to-`main` workflow (ADR 0024 §3), the
  server dispatches the client's conformance workflow on the client's `main`.
  The **image digest is a workflow input**.
- The response's `workflow_run_id` is kept (section 3). Nothing matches runs by
  name, time or digest.
- The intent of client ADR 0020 §4 is unchanged. Only the mechanism is, because
  `workflow_dispatch` needs a narrower grant and identifies its run.

### 2. The credential is a GitHub App

- An App owned by the author, **installed on `fm-squad-planner-client` only**,
  with one permission: **Actions: write**. That covers both sending the dispatch
  and reading the run. It has no Contents, Workflows or other grant.
- The App ID and private key are **GitHub Environment secrets in this repo's
  `staging` and `prod` Environments**, not repo-level secrets, so PR workflows
  cannot reach them (the same rule as ADR 0024 §3).
- Each job mints a 1-hour installation token with
  `actions/create-github-app-token`. No token is stored.
- **Creating the App is a manual, one-time step.** OpenTofu's GitHub provider
  cannot create Apps, so it sits beside ADR 0028's `bootstrap.sh` checklist
  rather than inside it.

### 3. The run is found through a commit status on the server SHA

- Right after dispatching, the staging deploy writes a commit status named
  **`client-conformance`** on the server commit, with state `pending` and
  `target_url` set to the client run's `html_url`. The workflow's own
  `GITHUB_TOKEN` can write statuses on this repo, so this needs no new
  credential.
- The `v*` step resolves tag → SHA → `client-conformance` status → run ID, reads
  the client run with an App token, and acts on its state:

| Client run | Prod step |
|---|---|
| `success` | proceeds, and sets the status to `success` |
| `queued` or `in_progress` | polls for up to **20 minutes**, then refuses |
| `failure`, `cancelled` or `timed_out` | refuses, naming the run URL, and sets the status to `failure` |
| no `client-conformance` status on the SHA | refuses |

- **A flaky client run is re-run in the client repo.** A re-run keeps the run
  ID, and the API reports its latest attempt, so nothing on this side changes.
- **A missing run is re-sent by hand.** A small `workflow_dispatch` workflow in
  this repo takes a SHA, looks up the digest staging deployed for it (as ADR
  0024 §3 step 1 does), re-sends the dispatch and rewrites the status. It runs
  in the `staging` Environment, which holds the App secrets.
- The check runs **before** prod migrations (ADR 0024 §3 step 3), so a refusal
  changes nothing in prod.

### 4. The override is a trailer in the annotated tag

- If the `v*` tag is **annotated** and its message carries a
  `Conformance-Override: <reason>` trailer with a non-empty reason, the prod step
  skips this check in every refusing state of section 3.
- The reason goes into the job summary, and the status is set to `success` with
  the description `overridden: <reason>`.
- A lightweight tag has no message and cannot override. A trailer with an
  empty reason counts as no override.
- **It bypasses only this check.** Migrations, ADR 0016's startup assertion and
  the rest of the deploy still run.
- The record is permanent: it lives in git, in the tag that shipped, which ADR
  0024 §3 already makes the release record.

## Alternatives rejected

- **`repository_dispatch`, as client ADR 0020 §4 first wrote it.** Its
  credential would need Contents: write on the client repo, and the run it
  starts has to be found afterwards by matching a `run-name` against the digest.
- **A fine-grained PAT.** It acts as the author, and it expires. An expired
  token would silently block both the dispatch and every prod release.
- **A staging job that waits on the client run and sets the status.** It would
  burn about 5–10 Actions minutes per merge against ADR 0024 §2's budget. The
  tag step waits only on releases, which are rare.
- **The client writing the status back to this repo.** It needs a second
  credential, pointing the other way.
- **No override.** It puts a client-side fix on the critical path of an urgent
  server fix, in a single-author project.
- **A `workflow_dispatch` input on the prod deploy as the override.** It works,
  but the reason would live only in Actions logs, which expire.

## Amendments

- **ADR 0024 §3**, the merge to `main`: a fourth step, after the staging deploy,
  dispatches the client's conformance and writes the `client-conformance`
  status. The `v*` tag gains a step between step 1 (look up the digest) and
  step 3 (prod migrations) that checks that status's run (sections 3–4).
  *Consequences*: the new build surface gains the GitHub App, its two secrets in
  each Environment, and the manual re-dispatch workflow.
- **Client ADR 0020 §4** and its CI-plan row: the server fires a
  **`workflow_dispatch`** with the digest as an input, not a
  `repository_dispatch`. The client's conformance workflow therefore declares a
  `workflow_dispatch` trigger with a `digest` input. Amended in the client repo
  in the same change.

## Consequences

- **New build surface**, none of it existing yet: the GitHub App and its
  installation; its ID and key in the `staging` and `prod` Environments; the
  dispatch and status steps in the merge workflow; the check step in the tag
  workflow; the manual re-dispatch workflow.
- **The client's CI still needs to pull the image by digest.** That grant is
  `Server Issues/server-half/issues/48-client-ci-registry-access.md`. On the
  dispatch path the digest arrives as the workflow input. PR runs still have to
  find staging's current digest another way.
- **A release can wait up to 20 minutes** if it is tagged while the client run
  is still going.
- **Nothing was provisioned.**

## Amended by

- **ADR 0030 (2026-11-14, the client pulls from a GHCR mirror)**: answers the
  open digest item in *Consequences*. The client pulls from a GHCR mirror with
  its own `GITHUB_TOKEN`, and runs that are not dispatched resolve the mirror's
  `staging` tag. The mirror step runs before the dispatch.
- **ADR 0035 (2026-12-17, conformance runs in the monorepo)**: §§1–3 no longer
  apply. There is no dispatch, no GitHub App and no `client-conformance` status:
  the client's conformance runs in the same CI as the server, and the
  `server-v*` step checks the `CI` run on the tagged commit, using §3's table.
  §4's override is unchanged.
