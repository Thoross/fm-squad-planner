# ADR 0028 — Infrastructure as code: OpenTofu in a third repo

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/43-infrastructure-as-code.md`
Research: `docs/research/terraform-providers-and-state.md` (branch
`research/terraform-providers-and-state`, `36a1cfb`)
Builds on: ADR 0005 (the domain layout), ADR 0012 (`mail.<domain>`), ADR 0013
(the Worker proxy), ADR 0014 (`auth.<domain>`), ADR 0024 (the deploy path,
secret bundles, spend cap, and no settings held only in the console), ADR 0025
(Neon pinned at 0.25 CU), ADR 0026 (alerting config is Terraform), and client
ADR 0011 (two client Workers on the shared zone).
**Amends ADRs 0013, 0024, 0025 and 0026, and client ADR 0011**: see
*Amendments*.

## Context

ADR 0024 lists a dozen GCP resources to provision and rules out settings held
only in the console. ADR 0026 §7 then put the alerting configuration in
Terraform. The author chose GCP, Cloudflare and Neon as the scope. No ADR had
adopted an IaC tool yet.

Ticket 44's findings, as of 2026-11-13:

- **Google (`hashicorp/google` 8.11.0)** covers every resource on ADR 0024's
  and ADR 0026's lists **except the Cloud Run spend cap**, which is GA in the
  Budget API but missing from the provider (issue #28575).
- **Cloudflare (v5.29.0)** covers the zone, DNS, Workers shells, routes and
  custom domains. It has **no Worker-secret resource**: `secret_text` bindings
  put the value in state. `wrangler deploy` overwrites the routes and vars it
  owns.
- **Neon's official provider is beta only** (`0.19.0-beta.0`, 2026-11-11). It
  pins min/max CU and imports projects, but is unverified on Free.
- **GCS in us-west1 is a $0 backend** with native locking. **Only OpenTofu**
  encrypts state and plans on the client side.

One more fact shapes the secrets decision: some resources store sensitive
values in state **as computed attributes, whatever we pass in**.
`neon_project` exports its default role's password and connection URI.
Write-only arguments keep our own inputs out of state, but they cannot help
with these computed values.

## Decision

### 1. OpenTofu, in a third repo

- **The tool is OpenTofu**, pinned to an exact version of at least 1.11 (for
  write-only arguments). The HCL and the providers are the same as Terraform's.
  It was chosen for client-side state encryption (§3), not for its licence.
- **The code lives in a new repo, `fm-squad-planner-infra`.** The Cloudflare
  zone is shared by the client (apex, `staging.`), the API (`api.`), Kinde
  (`auth.`) and Resend (`mail.`). No app repo owns it more than the other, so
  neither app repo holds the infrastructure. Both app repos only ship code
  (§5).

### 2. Three roots, three states

```
fm-squad-planner-infra/
  bootstrap.sh          # §6: what OpenTofu cannot create for itself
  modules/environment/  # everything that exists once per environment
  shared/               # everything that exists once
  staging/              # module "environment" for staging
  prod/                 # module "environment" for prod
```

| Root | Holds |
|---|---|
| `shared/` | enabled GCP APIs; the Artifact Registry repo and its cleanup policy (ADR 0024 §4); the `deployer` and `scheduler` service accounts; the app repos' WIF providers; the $1 alert budget; the Cloudflare zone and its non-Worker DNS (`www` redirect, Resend's `send.` and `resend._domainkey.` records, imported (*ADR 0034*), Kinde's `auth.` CNAMEs); the email notification channel (ADR 0026 §1) |
| `staging/`, `prod/` | that environment's API service and sweep job, its `api-*` and `sweep-*` service accounts and secret **containers** with IAM, its Scheduler job, its Neon project pinned at 0.25 CU, the API Worker shell and its custom domain, the client Worker shell and its custom domain, and its alert policies and (prod only) uptime check (ADR 0026 §2) |

- **Each root has its own state.** An apply to staging cannot touch prod's
  resources.
- The environment roots read `shared`'s outputs through
  `terraform_remote_state`.
- A change that spans roots is applied in order: shared, then staging, then
  prod. Staging is checked before prod, the same order as ADR 0024 §3.

### 3. State: GCS, versioned, encrypted with a passphrase

- **One bucket in `us-west1`**, in the `fm-squad-planner` project, with object
  versioning on, uniform bucket-level access, and one prefix per root. Locking
  is GCS-native.
- **Every state and plan file is encrypted on the client side** by OpenTofu,
  using a `pbkdf2` key provider fed from a passphrase. Cloud KMS was rejected:
  about $0.06 per key per month breaks $0.
- The passphrase is a GitHub Environment secret on the infra repo, with one copy
  in the author's password manager. **Losing it loses the state**, not the
  infrastructure. Recovery is `import` blocks.
- **Bucket IAM is not the secret boundary.** The Neon passwords that state
  holds as computed attributes are covered by the encryption.

### 4. CI applies; a PR plans

- **Pull request:** `tofu plan` on all three roots. The plans are posted to the
  PR.
- **Merge to `main`:** `tofu apply` on shared, then staging, then prod. Each is
  its own job and needs the one before it, so a failure stops the chain.
- **Weekly:** a scheduled `plan` on all three roots. A non-empty plan fails the
  run, and GitHub emails the failure. That is the drift report.
- **Identity:** a new **`infra` service account**, reached through WIF. Its
  provider's condition pins `repository == "Thoross/fm-squad-planner-infra"`
  and the `main` ref or a pull request. No key exists. Its roles are
  admin-level on the one project: Run, IAM and service accounts, Secret Manager
  (containers and IAM, not versions), Artifact Registry, Scheduler, Monitoring,
  Service Usage. It also needs `billing.costsManager` on the billing account,
  for the alert budget.
- **The other credentials are GitHub Environment secrets on the infra repo:**
  - the state passphrase;
  - a Cloudflare API token scoped to this zone (Zone Read, DNS Edit, Workers
    Routes Edit) and to this account's Workers Scripts;
  - a Neon org API key for the org that holds both projects.

  None of these is a Secret Manager version, so ADR 0024 §1's budget (4 of 6)
  is untouched.

### 5. OpenTofu owns long-lived things; the app repos ship code

**Cloud Run.** OpenTofu owns each service and job: its service account,
scaling, CPU and memory, concurrency, startup boost, billing mode, and secret
mounts (ADR 0024 §§5–6). It sets `lifecycle.ignore_changes` on the container
image, the container env, and the `client` and `client_version` fields. The
server repo's CI keeps deploying the digest and `deploy/<env>.env.yaml`
(ADR 0024 §§3, 8). An emergency `--update-env-vars` (ADR 0023) is therefore not
drift.

- **Secret bundles are mounted as files**, not as env vars, so the deploy's env
  file can never clobber them. The API and the sweep read their bundle from a
  path, for example `/secrets/bundle.json`.
- `deletion_protection` is left on, the provider's default, for the prod
  service.
- OpenTofu creates the services before any image exists, so the first apply
  uses a public placeholder image. CI's first deploy replaces it.

**Workers.** OpenTofu owns the four Workers as code-free `cloudflare_worker`
shells, plus their four custom domains: the two API hosts (ADR 0013) and the
two client hosts (client ADR 0011). `wrangler` uploads versions and deploys
them.

- **A Wrangler config in either repo declares no routes and no custom
  domains.** `wrangler` would overwrite them on every deploy, and they need one
  owner.
- **Worker secrets stay `wrangler secret put`** (ADR 0024 §1), so they never
  reach state.
- The client's per-PR `wrangler versions upload` previews are unchanged.

### 6. What OpenTofu does not create

**`bootstrap.sh`, run once by hand, in a fixed order:**

1. links the existing `fm-squad-planner` project to the billing account
   (ticket 18);
2. creates the state bucket;
3. creates the WIF pool, the infra repo's provider, and the `infra` account
   with its roles;
4. creates the **Cloud Run spend cap** through the Budget API (ADR 0024 §7),
   because the provider cannot.

The project, the billing link and the bucket are then read as **data sources**,
never managed, so no apply can delete the project or its own state. The script
is idempotent and lives in the repo, so none of it is held only in the console.

**The spend cap moves into OpenTofu with an `import` block** once the Google
provider supports it. Until then the weekly drift plan cannot see it. The
runbook's monthly checklist confirms it is still set at $5.

**Neon:**

- The existing Free project `dawn-unit-49459548` is **imported as staging**.
- Prod is **created** by OpenTofu in `aws-us-west-2`, the region nearest
  Cloud Run's `us-west1`.
- The probe project's region was never chosen deliberately, and a Neon project
  cannot change region. If the probe is far away, that costs staging latency
  only.
- **The beta provider is pinned exactly** and proven on staging (import, then
  the 0.25 CU pin) before prod is created.

### 7. OpenTofu writes no secret values

OpenTofu creates the secret containers, the IAM on them, and the Neon projects.
It **never mints a credential and never writes a secret version.**

- **Every credential value is minted outside OpenTofu:**
  - the project-scoped Neon API key, in the Neon console (ADR 0025 §5);
  - the Kinde credentials;
  - the origin secret, with `openssl rand`.

  Each is held as a GitHub Environment secret on the server repo.
- **The server repo's CI stays the only writer of bundle versions** (ADR 0024
  §1), so each bundle has one writer.
- **The `neondb_owner` URL** that migrations use is copied by hand, once per
  environment, from `tofu output` into the server repo's GitHub Environment.
  It is copied again only if the Neon project is ever recreated.

### 8. Version pins

Providers are pinned exactly, not by range, and the lock file is committed:

- `hashicorp/google` 8.11.x;
- `cloudflare/cloudflare` 5.29.x;
- `neondatabase/neon` `0.19.0-beta.0`.

Two of the resources in use are beta: `cloudflare_worker` and the whole Neon
provider. An upgrade is a PR whose plan is read before merge.

## Alternatives rejected

- **The server repo's `infra/`.** It already has WIF. It was rejected because
  half the zone and two of the Workers are the client's.
- **Split by repo** (each app repo manages its own resources). It means two
  states, a zone ID passed across them, and two Cloudflare tokens.
- **One root and one state.** Every apply would plan prod, and one mistake hits
  both environments.
- **Workspaces.** The shared singletons would need a third root anyway.
- **Terraform with GCS.** Neon's computed passwords would sit in plaintext
  state, and bucket IAM would be their only guard.
- **HCP Terraform Free.** It adds a vendor and an account, and HashiCorp could
  read the state.
- **Applying locally, by hand.** It gives no audit trail, the applied state
  drifts from `main` when an apply is forgotten, and there is no drift check.
- **OpenTofu owning the image.** Every release would be an admin-credentialed
  apply, against ADR 0024's digest promotion.
- **Leaving the Workers out of IaC.** It avoids the beta resource, but the
  custom domains and shells would stay console or Wrangler state.
- **OpenTofu minting Neon keys, or owning whole bundles.** The first gives a
  bundle two writers, or couples the server's deploy to the infra repo's
  state. The second rewrites ADRs 0016 and 0024's credential flow.
- **Waiting for the provider's spend cap before provisioning prod.** It could
  block launch indefinitely, for a single resource.
- **Leaving Neon out until its provider is GA.** That narrows the author's
  scope, and the import and pin are proven on staging first.

## Amendments

- **ADR 0013**: the Worker's code and `wrangler.toml` stay in the server repo.
  Its **custom domains move to OpenTofu**, and `wrangler.toml` declares none.
  The Worker exists as a shell before its first deploy.
- **ADR 0024:**
  - §1: bundles are mounted as **files**, not env vars.
  - §2: a seventh service account, `infra`, and a second WIF provider, for the
    infra repo.
  - §7: the spend cap is created by `bootstrap.sh` until the provider supports
    it.
  - *Consequences*: everything in its "new build surface" except the
    Dockerfile, the workflows, the env files and the semaphore is now
    OpenTofu's.
- **ADR 0025 §2**: the 0.25 CU pin is set in OpenTofu, not by hand at
  provisioning. The existing Free project becomes **staging**.
- **ADR 0026 §7**: closed. The channel is in `shared/`. The policies and the
  uptime check are in the environment roots.
- **Client ADR 0011:**
  - §2: `fmsp-client` and `fmsp-client-staging` and their custom domains are
    **created by OpenTofu** in the infra repo, and the client's
    `wrangler.jsonc` declares no routes or custom domains.
  - §4 and *Consequences*: the client's Cloudflare token only needs Workers
    Scripts Edit.
  - Its *Out of scope* provisioning list is now the infra repo's.

## Consequences

- **New repo:** `fm-squad-planner-infra`, with the three roots and the module,
  `bootstrap.sh`, three workflows (PR plan, merge apply, weekly drift), and a
  README linking here and to client ADR 0011.
- **The order to provision:**
  1. ticket 18's billing account is reopened;
  2. `bootstrap.sh` runs;
  3. `shared` is applied;
  4. the registrar's nameservers point at the zone;
  5. staging is applied, importing the Neon project;
  6. the server's first staging deploy runs;
  7. prod is applied;
  8. a `v*` tag deploys prod.
- **The API and the sweep read their secrets from a file path.** This is a
  small change to config loading.
- **Two checks at provisioning:**
  - the Neon beta provider works on Free (the staging import and pin);
  - `ignore_changes` on `client` and `client_version` stops `gcloud run deploy`
    showing up as drift. Ticket 44 could not verify this.
- **One watch item:** the Google provider's `spend_cap` support. When it
  lands, import the cap and drop step 4 of `bootstrap.sh`.
- **Nothing was provisioned.**
