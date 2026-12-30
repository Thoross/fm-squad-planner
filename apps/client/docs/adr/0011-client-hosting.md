# ADR 0011 — The client is hosted on Cloudflare, built in GitHub Actions

Status: Accepted
Date: 2026-11-10
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/15-where-the-client-is-hosted.md`
Related: ADR 0001 (shared seam — the build-side token), ADR 0008 (static SPA),
server ADR 0004 (API on Cloud Run, client hosting left open), server ADR 0005
(domain layout), server ADR 0009 (`FMSP-Wire`)

## Context

Vercel was never decided. It entered as an aside while ADR 0001 was being
written and reached four committed files before being walked back to a stated
requirement: *a build must obtain the shared-package token without committing it
and without baking it into a pullable layer*. The author then put Vercel in
doubt on its own account — the drivers were **lock-in and platform friction**,
not cost.

ADR 0008 made the client a static SPA, so the host is a static host. Server ADR
0005 fixed what that host must serve: the client on the **apex**, one staging
hostname `staging.<domain>`, and per-PR previews that run **local mode only**,
so wildcard preview domains and preview protection are not needed.

Lock-in for a static SPA was always small — `adapter-static` output is plain
files any host serves. What remained couplable was the **build**: a host that
builds from the repo owns the build configuration and needs the shared-package
token in its own settings.

## Decision

### 1. GitHub Actions builds; the host only receives `build/`

The client is built in this repo's GitHub Actions, never by the host. The host
is handed the finished `adapter-static` output. The only host-specific pieces in
the repo are the deploy step in the workflow and a small `wrangler.jsonc`.

### 2. The host is Cloudflare Workers static assets

Two Workers, each serving the same `build/` directory with
`assets.not_found_handling = "single-page-application"`, which returns
`index.html` for any path that is not a file — the adapter's fallback:

| Worker                | Custom domain       | Deployed by                 |
| --------------------- | ------------------- | --------------------------- |
| `fmsp-client`         | `<domain>` (apex)   | a `v*` tag                  |
| `fmsp-client-staging` | `staging.<domain>`  | every merge to `main`       |

Per-PR previews are **versions of the staging Worker**: every push to a PR runs
`wrangler versions upload` against `fmsp-client-staging`, which creates a
version without deploying it and returns a Version URL on `workers.dev`, posted
as a PR comment. Production's version history therefore holds only tagged
releases.

Cloudflare was chosen over Firebase Hosting, Netlify and Vercel because requests
to static assets are free and unlimited, the free plan stops rather than bills,
it keeps the client's spending separate from the API's GCP billing account (the
coupling server ADR 0003 left Supabase over), and — if the API's own custom
domain goes through a Cloudflare Worker — it adds no vendor at all. GitHub Pages
was ruled out: no previews, one custom domain per repository, and an SPA
fallback only via a `404.html` that returns status 404.

### 3. Production deploys on a tag, not on merge

> **Amended 2026-12-30, planning sc-55:**
>
> - **The tag is `client-v*`**, here and in §2's table. The client and server now
>   share a repo, and the server releases on `server-v*`.
> - **It deploys from the `prod` GitHub Environment**, whose tag rule gains
>   `client-v*` (server ADR 0024 §3). The Environment's Cloudflare token must
>   cover `fmsp-client` as well as `fmsp-api`.
> - **It ships the `client-build` artifact from the tagged commit's CI run**, and
>   never rebuilds, so production gets the bytes staging ran (§5). The artifact
>   is kept for 90 days. A tag is refused if its artifact has expired, or if its
>   commit didn't build the client.
> - ADR 0020 §8 says which smoke the tag waits on.

A merge to `main` reaches staging only. Production moves when a `v*` tag is
pushed — the same shape the shared package publishes on. The client and API
must agree on `FMSP-Wire` (server ADR 0009), so a client change that needs a new
API waits on staging until the API ships, rather than going live ahead of it.

### 4. The build obtains the shared package with its own `GITHUB_TOKEN`

`@thoross/fm-squad-planner-shared` grants this repository **Read** under its
package settings' *Manage Actions access*. GitHub's npm-registry docs:
"`GITHUB_TOKEN` can be used if the repository is granted read access to the
package." The workflow sets `permissions: packages: read` and installs with
`NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`.

So **the client's build needs no classic PAT at all**. ADR 0001's requirement is
met by construction: the token is minted per run, never committed, never stored
on the host, and `build/` is static output containing no credential. Developers
still install from their own `~/.npmrc` locally.

The one Cloudflare credential is a scoped API token for `wrangler`, held as a
GitHub Actions secret.

### 5. One build is promoted; the API origin is derived at runtime

> **Amended by ADR 0025 (2026-11-14):** the hostname now picks the Kinde
> config (domain, client id, audience, `useLocalStorage`) as well as the API
> origin. The apex entry hard-codes `useLocalStorage: false`, which replaces
> server ADR 0015's build-time gate on this client. `localhost` gets a
> staging-Kinde entry only behind `import.meta.env.DEV`.

The bundle carries no environment. At startup it derives the API origin from its
own hostname:

- On `<domain>` → `https://api.<domain>`.
- On `staging.<domain>` → `https://api.staging.<domain>`.
- On **any other host** — a `workers.dev` Version URL, `localhost` — there is
  **no API**. The app runs local mode only, and account UI says accounts are not
  available here.

This makes server ADR 0005's "previews run local mode only" **true by
construction**: a preview cannot reach staging or production auth even if CORS
were misconfigured. It also means the bytes tested on staging are the bytes
production serves after the tag, rather than a second, untested build.

Local development against a locally-running API needs an override (a dev-only
variable or a `localhost` rule). That is a build detail, left to the build.

## Consequences

- **The domain's DNS moves to Cloudflare.** A Workers custom domain requires an
  active Cloudflare zone, and an apex custom domain cannot coexist with an
  existing CNAME on that hostname. This is a nameserver change, not a registrar
  transfer.
- **It narrows server ticket 31** (`Server Issues/server-half/issues/31-…`, how
  `api.<domain>` reaches Cloud Run). With DNS already on Cloudflare, the Worker
  proxy route adds no new vendor. A Cloud Run domain mapping still works behind
  Cloudflare DNS if its record is DNS-only rather than proxied. Firebase Hosting
  for the API would put a second static-capable host beside this one.
- **Lock-in is one workflow step plus DNS.** Moving hosts means replacing the
  `wrangler` commands and re-pointing records; the adapter, the build and the
  app do not change.
- **Previews are on `workers.dev`, cross-site from the API.** Harmless because
  they never talk to it (§5). Version URLs cannot be served from a custom
  subdomain, so that limitation is accepted rather than worked around.
- **ADR 0001's PAT asymmetry is gone on the client side**: the API takes a PAT
  through a BuildKit secret mount; the client takes none. Its *Consequences* now
  point here.
- **This fills the client-hosting half that server ADR 0004 left open.**
- **Out of scope:** provisioning — buying or moving the domain, creating the
  Workers and their custom domains, the Cloudflare token, the package-access
  grant, and the workflow itself. Build work; no decision waits on it.
