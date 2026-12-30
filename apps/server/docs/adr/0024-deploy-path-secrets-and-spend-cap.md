# ADR 0024 — The API's deploy path, its secrets, and its spend cap

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/37-deploy-path-and-secrets.md`
Builds on: ADR 0003 (Neon Free), ADR 0004 (Cloud Run, Secret Manager), ADR 0005
(prod and staging), ADR 0011 (cold starts accepted), ADR 0013 (the Worker and
its origin secret), ADR 0016 (the `app` and `sweeper` roles, the sweep job),
ADR 0019 (the Kinde Management API credential), ADR 0022 (12 MiB bodies), ADR
0023 (`max-instances = 2`, the limits as environment variables), and the
findings in `docs/research/gcp-and-neon-cost-verification.md` (ticket 17).
**Amends ADRs 0003, 0004, 0016 and 0023**: see *Amendments*.

## Context

ADR 0004 put the API on Cloud Run at $0 and left the build pipeline, the secret
layout and image storage undecided. Ticket 17 then checked ADR 0003's and ADR
0004's cost figures. Most held, but six needed correcting, and two of them bind
here: Artifact Registry's 0.5 GiB-month is the tightest GCP allowance, and
Secret Manager's six free versions are counted per replica location.

Later ADRs added to what has to be deployed:

- the Worker's origin secret, which needs a current and a previous value while
  it rotates (ADR 0013);
- separate `app` and `sweeper` database credentials, which the API must not be
  able to read across (ADR 0016);
- a Kinde Management API credential for the API and another for the sweep
  (ADRs 0016 and 0019);
- a daily sweep job (ADR 0016);
- 12 MiB request bodies, which cost about 50–100 MiB of heap each to parse
  (ADR 0022);
- two instances at most per environment (ADR 0023).

Kept one secret per value, that is five secrets per environment. Across prod and
staging that is ten, against a free budget of six.

All figures below are per **billing account**, which this project has to itself
(ticket 18).

## Decision

### 1. Secrets: one bundle per process per environment

Four secrets, each a JSON object holding everything one process needs:

| Secret | Read by | Holds |
|---|---|---|
| `api-prod`, `api-staging` | that environment's API service | Worker origin secret (`current`, and `previous` while rotating), the `app` database URL, the API's Kinde Management API credential |
| `sweep-prod`, `sweep-staging` | that environment's sweep job | the `sweeper` database URL, the sweep's Kinde Management API credential |

- **Four active versions in normal running**, against six free. The two spare
  versions absorb rotations. Charges are prorated by time, so a brief overlap
  costs a fraction of a cent even if it goes over.
- **Automatic replication only.** A user-managed policy across three locations
  would triple the count (ticket 17).
- **Superseded versions are destroyed, not disabled.** Disabled versions still
  count (ADR 0004).
- **ADR 0016's isolation is kept by IAM.** Access is granted per secret, and the
  bundles split exactly where ADR 0016 draws its line. The API's identity cannot
  read `sweep-*`.
- Rotating any one value writes a new version of the whole bundle and redeploys
  the process that reads it. At this scale that cost is accepted.

**Kept out of Secret Manager.** These are **GitHub Environment secrets** used
only by CI, and Cloud Run never reads them:

- the `neondb_owner` connection string, which migrations use (ADR 0016);
- the Cloudflare API token, which `wrangler deploy` uses;
- the Worker's copy of the origin secret, set with `wrangler secret put`.

**Rotating the origin secret** (ADR 0013, with no downtime):

1. Write a new `api-<env>` version with `current` set to the new value and
   `previous` set to the old one. Deploy the API.
2. `wrangler secret put` the new value on that environment's Worker.
3. Write another version with `previous` removed. Deploy the API.
4. Destroy the superseded versions.

### 2. Build and authentication: GitHub Actions with Workload Identity Federation

- **GitHub Actions builds and pushes the image. Cloud Build is not used.** CI
  already lives in GitHub, and migrations and `wrangler deploy` need GitHub
  Environment secrets anyway, so one pipeline does everything.
- **Build budget.** A build and push takes about 3–5 minutes, against GitHub
  Free's $12 a month of included compute (about 2,000 Linux minutes for a
  private repo). Builds use the GitHub Actions layer cache, which is 10 GB per
  repo and separate from the 500 MB artifact allowance. Nothing is uploaded as
  an Actions artifact.
- **No service-account key exists anywhere.** CI authenticates with **Workload
  Identity Federation**: GitHub's OIDC token is exchanged for short-lived GCP
  credentials. The provider's attribute condition pins
  `repository == "Thoross/fm-squad-planner-server"`, and the GitHub environment
  or ref, as below.
- **Identities:**

| Service account | Can |
|---|---|
| `deployer` (CI) | push to Artifact Registry; deploy the services and jobs; act as the runtime accounts; **add versions** to the four secrets and destroy old ones, but **not read** them |
| `api-prod`, `api-staging` | read its own `api-*` secret |
| `sweep-prod`, `sweep-staging` | read its own `sweep-*` secret |
| `scheduler` | `run.invoker` on the two sweep jobs only |

`deployer` needs to add versions because CI sets the `app` and `sweeper`
passwords with `ALTER ROLE … PASSWORD` and writes them into the bundles (ADR
0016).

Prod and staging share **one GCP project**. They are kept apart by these
identities, by separate secrets and by separate services. One project is also
what the spend cap in section 7 is scoped to.

### 3. Promotion: build once, promote the digest

- **A merge to `main`:**
  1. builds the image once, tagged with the commit SHA;
  2. runs **staging migrations**;
  3. deploys the staging API service, sweep job and Worker.
- **Pushing a `v*` tag** on a commit already on `main` deploys to prod. It does
  **not rebuild**:
  1. looks up the digest that staging deployed for that SHA;
  2. adds the tag's name to that image;
  3. runs **prod migrations**;
  4. deploys that exact digest, and the prod Worker.

  Prod therefore only ever runs bytes that staging ran first.
- **Why a tag rather than an approval gate.** Required reviewers on GitHub
  Environments are not available for private repos on GitHub Free. A tag also
  leaves a lasting record of what shipped and when. The `prod` GitHub
  Environment accepts only `v*` tags, so its secrets cannot be reached from a
  branch build.
- **Migrations always run before the new revision, so every migration is
  expand/contract.** Each one must be safe for the revision that is *currently*
  running. A destructive change ships as a second migration in a later release.
- **The startup assertion is the deploy gate.** ADR 0016's assertion runs
  against real Neon as the new revision starts. If it fails, the revision never
  becomes ready and Cloud Run keeps traffic where it was.
- **Pull requests get no deployment.** They run the Postgres and PgBouncer
  containers (ADR 0016 §6). The loss of per-PR previews stands as ADR 0004
  recorded it.

### 4. Artifact Registry: one repository, a cleanup policy

- **One Docker repository, `api`, in `us-west1`**, the same region as every
  service and job, so image pulls are free. Staging and prod share it, which
  promoting by digest requires.
- **Cleanup policy.** A keep rule always beats a delete rule:
  - **keep** the 3 most recent `v*`-tagged versions: prod, and two to roll
    back to;
  - **keep** the 5 most recent versions of any kind, which covers staging;
  - **delete** everything else older than 7 days, tagged or not.
- **Size.** Stored size counts compressed layers, and layers are shared between
  images. With two base-image generations at about 40–75 MB each, plus about
  eight app layers at 5–15 MB each, the worst case is about **250 MB**, half the
  allowance.
- The policy is created **in dry-run first**, and switched on after one cycle
  shows what it would delete.
- **The running image is never at risk.** It is always inside a keep rule.
  Cloud Run also "keeps this copy while a serving revision uses it"
  (*Deploying*, Cloud Run docs), so deleting the registry image would not stop
  it scaling.
- **Rollback reaches back two releases.** It works by
  `gcloud run services update-traffic` to an earlier revision. That revision is
  not serving, so Cloud Run's own copy is not guaranteed, and the registry image
  must still exist. Going further back means deploying a rebuilt tag.

### 5. The sweep job: the same image, its own entrypoint

- Each environment has a Cloud Run Job, `sweep-prod` or `sweep-staging`. It runs
  the API's image with its command overridden to `node dist/sweep.js`, as its own
  service account and with its own secret bundle.
- **One image** means one build and one set of images for the cleanup policy to
  manage. It also means the sweep and the API cannot drift apart on the schema or
  the data layer, because the same workflow step deploys both from the same
  digest.
- **ADR 0016's isolation comes from identity, not from the image.** The sweep's
  code is present in the API's image but does nothing there. Without the
  `sweeper` credential it cannot list anything.
- **One Cloud Scheduler job per environment**, daily, calling the Jobs `run`
  API with an OAuth token from `scheduler`. That is 2 of the 3 free Scheduler
  jobs. Prod and staging run at different hours, so a failure in one is easy to
  tell apart.
- The job runs with 1 vCPU, 512 MiB, one task and at most one retry. It is
  idempotent, so the next day catches anything missed.
- **Cost:** Jobs have their own free allowance of 240,000 vCPU-seconds and
  450,000 GiB-seconds (ticket 17). A daily run of under a minute uses under 1%
  of it.

### 6. Instance size and concurrency

The API service, in both environments:

- **1 vCPU and 512 MiB, request-based billing.** Only request-based billing
  carries the 2M / 180,000 / 360,000 free allowances. At this size, CPU is the
  meter that binds first.
- **Concurrency 80 and `max-instances = 2`** (ADR 0023), with `min-instances`
  0 (ADR 0011). **Startup CPU boost on**, which costs nothing extra under
  request-based billing and shortens the cold start ADR 0011 accepted.
- **At most 3 large bodies are parsed at once per instance.** Any request whose
  `Content-Length` is over 1 MiB must take one of 3 slots before its body is
  read.
  - If no slot frees within about 10 seconds, it gets a `503` with
    `Retry-After`.
  - Smaller requests never wait for a slot. That covers reads, `/v1/wake` and
    ordinary edits.
- **Node runs with `--max-old-space-size=384`.** About 80 MiB of baseline plus
  3 × 100 MiB of parsing fits inside the container. A burst of maximum-size
  bodies therefore queues instead of killing the instance.

Setting Cloud Run concurrency to about 4 would also be safe, and needs no code.
It was rejected because every small request would queue behind uploads, with 8
requests in flight across both instances before Cloud Run returned `429`s.

### 7. Keeping it $0: a native spend cap and an alert budget

**"$0" means $0 for legitimate use.** It is not a promise that holds against
any traffic. The exposure:

- **Through the Worker, the ceiling is hard.** Cloudflare stops at 100,000
  requests a day (ADR 0013). Saturating that ceiling every day for a month costs
  about $1–10 a month, depending on CPU per request. That is about 20 ms
  realistically, and 200 ms in ticket 36's pessimistic estimate.
- **Direct calls to `run.app` have no daily ceiling.** The API rejects them with
  a bare `404` (ADR 0013), but a rejected request has still "reached the
  container", so Cloud Run bills it at $0.40 per million, plus instance time.
  `max-instances = 2` bounds the instance time but not the request count.

The controls:

1. **A Cloud Run spend cap of $5 a month on the project.** Cloud Run is one of
   the four services eligible for Cloud Billing's spend cap budgets. When
   estimated spend for the service passes the amount, "all new usage for the
   specific service in the specified project is paused" until it is lifted by
   hand or the month resets (*Manage spend cap budgets*, Cloud Billing docs).
   - **It covers everything on Cloud Run** in the project: both API services
     and both sweep jobs.
   - **It is measured gross**, before the free tier and credits. Normal use
     costs about $0.30 a month gross, so a $5 cap leaves room for legitimate
     traffic while still catching abuse.
   - **While it is enforced**, the client falls back to local mode, as it does
     at the Worker's ceiling.
2. **An alerts-only budget of $1 a month** (net) on the billing account. It
   emails at 50% and 100%, so any real charge from any service is noticed. This
   is the budget ADR 0004 makes a prerequisite of using the account.

**Both controls lag.** The spend cap uses estimated costs and is "much faster"
than reporting, but Google says it "isn't instant and any cost overages are
billed as normal". Budget alerts can take "several hours" to arrive, and cost
data typically takes up to a day. **The worst case is a one-off overrun of a
few to a few tens of dollars**, after which the cap holds for the rest of the
month.

**Recorded, not acted on:** Cloud Run's pricing says "requests denied by IAM
policy are not billed". So a private service, with the Worker proving itself to
Google, would make direct-`run.app` floods free. ADR 0013 rejected that design
for its complexity (a Google signing key stored at Cloudflare, and a clash over
the `Authorization` header), not for cost. Those reasons stand, and the spend
cap bounds what is left, so ADR 0013 is **not reopened**. If floods ever happen
in practice, this is the lever.

### 8. Non-secret settings live in the repo

- `deploy/staging.env.yaml` and `deploy/prod.env.yaml` hold every non-secret
  environment variable: ADR 0023's `NEW_ACCOUNTS_PER_DAY`,
  `NEW_ACCOUNTS_PER_IP_PER_DAY` and `READ_BYTES_PER_DAY`, the Kinde domain and
  client ID, and the like. Every deploy applies the whole file to the service
  and the job, so what runs is what is in git.
- **A change is a commit.** Staging picks it up on merge, and prod on the next
  `v*` tag.
- **The emergency override.** ADR 0023's
  `gcloud run services update --update-env-vars` still takes effect in seconds.
  It **must be followed by a commit to the file**, or the next deploy reverts it.
- The Worker keeps its upstream URL per environment in `wrangler.toml`
  (ADR 0013), under the same rule.

## Alternatives rejected

- **One secret per value.** Ten versions against six free. It breaks $0 by
  about $0.24 a month, before rotations.
- **A second billing account for staging.** Doubles every allowance, at the
  price of a second account and a second budget to watch.
- **One Kinde credential shared by the API and the sweep.** Saves a value but
  not a version once secrets are bundled, and it blurs ADR 0016's boundary.
- **Cloud Build.** It splits the pipeline across two systems, and its free
  minutes are labelled promotional.
- **A service-account JSON key in GitHub.** A long-lived credential with
  project-wide reach. Workload Identity Federation costs nothing and removes it.
- **An approval gate for prod.** Not available on private repos under GitHub
  Free.
- **A separate image for the sweep.** Twice the build time and storage, to keep
  apart code that shares the data layer.
- **A homemade off switch** (a budget notification to Pub/Sub, then a function
  that removes public access). It works, but it lags as much as the native cap
  and needs code. The native cap does the same with configuration alone.
- **Disabling billing as the off switch.** It also stops Artifact Registry and
  Secret Manager, which is far more to recover from.
- **Settings held only in the console.** Invisible, and they drift from git.

## Amendments

**ADR 0003, ticket 17's corrections:**

- **"Genuinely free" `e2-micro`** (*Alternatives considered*). It is not free:
  the external IPv4 address costs about $3.65 a month. The rejection stands;
  the word "genuinely free" does not.
- **Neon's 5 GB of public transfer per project per month.** Not mentioned in
  0003. Exhausting it **suspends the compute** rather than billing. That is a
  downtime risk of the shape 0003 rejected Supabase for. It will not bind at
  this scale.

**ADR 0004, ticket 17's corrections and one from this ADR:**

- **The Cloud Run free allowances** (2M / 180,000 / 360,000) are the
  **request-based billing** figures. Instance-based billing has different
  allowances and bills the whole instance lifetime. The API uses request-based
  billing (section 6).
- **$0 holds only with cold starts accepted.** A minimum instance is billed, so
  0004's cold-start remark and its $0 claim conflicted. ADR 0011 resolved this
  by accepting cold starts.
- **Artifact Registry and Cloud Build were unpriced.** Artifact Registry gives
  0.5 GiB-month free, and same-location pulls are free. It is the binding GCP
  allowance and needs the policy in section 4. Cloud Build is not used
  (section 2).
- **Secret Manager's six versions are counted per replica location.**
  Automatic replication is required (section 1).
- **"GCP has no hard spend cap"** (*Consequences*). No longer true: Cloud Run
  is eligible for a spend cap budget, adopted in section 7.
- **"Cloud Build or equivalent CI"** (*Consequences*) is GitHub Actions with
  Workload Identity Federation (section 2).

**ADR 0016:**

- §1, "Credentials live in Secret Manager, one secret per role": each role's
  credential is one field of that process's **bundle** (section 1). Its rule
  that the API's identity cannot read the sweeper's credential is kept.
- *Consequences*, "Open item: whether a once-a-day Cloud Run Job stays at $0":
  **closed, yes** (section 5). The fallback sweep service is not needed.

**ADR 0023:**

- The `--update-env-vars` override for the new-account limits is
  emergency-only, and must be followed by a commit to `deploy/<env>.env.yaml`
  (section 8).

## Consequences

- **New build surface.** None of it exists yet:
  - the Dockerfile;
  - the two workflows (merge to `main`, and `v*` tags);
  - the Workload Identity pool and provider;
  - the six service accounts;
  - the four secrets;
  - the Artifact Registry repository and its policy;
  - the two Scheduler jobs;
  - the spend cap and the alert budget;
  - the `deploy/*.env.yaml` files;
  - the 3-slot semaphore middleware.
- **Before anything is deployed:** the billing account is open and linked
  (ticket 18), the $1 budget and the $5 spend cap exist, and the
  Artifact Registry policy has run once in dry-run.
- **Two figures to re-check when provisioning:** Cloud Scheduler's 3 free jobs
  per billing account (its pricing page did not render, so this is from general
  knowledge), and the spend cap's eligibility list. That feature is new, and the
  free tiers have moved inside a year before (ticket 17).
- **Alerting stays open** as fog on the map. The two budgets cover cost. They
  do not cover uptime or error rates.
- **Nothing was provisioned.**

## Amended by

- **ADR 0029 (2026-11-14, client conformance gates prod)**: §3's merge to `main`
  gains a step after the staging deploy that sends a `workflow_dispatch` to the
  client's conformance workflow, with the digest as an input, and writes a
  `client-conformance` commit status holding the run's URL. The `v*` tag gains a
  check before prod migrations that refuses unless that run is green, waits up to
  20 minutes for one in progress, and honours a `Conformance-Override:` trailer
  in an annotated tag. The credential is a GitHub App with Actions: write on the
  client repo only.
- **ADR 0030 (2026-11-14, the client pulls from a GHCR mirror)**: §3's merge to
  `main` copies each staging image to `ghcr.io/thoross/fm-squad-planner-api`
  with its digest unchanged, moves a `staging` tag and keeps the 2 newest
  versions, before ADR 0029's dispatch. §4's "image pulls are free" holds only
  for Google Cloud pulls in the same region: pulls to GitHub's runners are billed
  internet transfer, which is why the client does not pull from Artifact
  Registry.
- **ADR 0035 (2026-12-17, conformance runs in the monorepo)**: replaces ADR
  0029's and 0030's steps. §3's merge to `main` has no mirror or dispatch step,
  and the tag is `server-v*`. Before prod migrations, the tag's step checks that
  the `CI` run on the tagged commit passed, waiting up to 20 minutes, and honours
  ADR 0029's `Conformance-Override:` trailer.
- **Server v1 ticket 19 (2026-12-21, the deploy sets the Worker's secret)**:
  staging's deploy uploads the Worker's copy of the origin secret with its code
  (`wrangler deploy --secrets-file`), so §1's and ADR 0028 §5's
  `wrangler secret put` applies only to prod, until ticket 21. §1's rotation
  order holds: the API deploys first, and step 2 is part of that same run.
- **Server v1 ticket 21 (2026-12-26, the tag deploys prod's Worker)**: a
  `server-v*` tag now deploys `fmsp-api` the same way, so `wrangler secret put`
  is not needed in either environment.
- **sc-55 (2026-12-30, the client releases from `prod`)**: §3's `prod` GitHub
  Environment accepts `client-v*` tags as well as `server-v*` (client ADR 0011
  §3). A branch build still can't reach its secrets, but a client release job
  can now read the server's.
