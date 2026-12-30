# ADR 0020 — One storage spec runs against both stores and the real API, and CI gates every PR on it

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/27-test-strategy.md`
Related: ADR 0002 (the storage interface; local behaves like the server), ADR
0003 (migrations and frozen fixtures), ADRs 0005–0007 and 0015 (the keyboard
contracts), ADR 0011 (hosting and the deploy workflow), ADR 0014 (the import
pipeline); server ADRs 0014–0017 (Kinde, the session model, RLS, staging mail)

## Context

The tooling was fixed by the scaffold: Vitest in node and in real-Chromium
browser mode, and Playwright. What each seam is tested by, and when CI runs it,
was not. ADR 0002 makes the strongest claim to test: the local store and the
API-backed store are two implementations of one contract, so a feature written
against it works in either mode without knowing which.

## Decision

1. **One conformance spec, two stores.** `describeSaveStore(makeStore)` is one
   spec for the `SaveStore` contract. It runs against the local store over real
   IndexedDB in browser mode, and against the remote store over the **real
   API**, not a fake and not recorded fixtures.
2. **The real API is the image staging runs**, by digest, with **Postgres 18**
   (Neon runs 18) and a **local test issuer**: a small JWKS issuer beside the
   container that mints one token per test user. The API's issuer/JWKS setting
   is an env var; production's value is set by Terraform.
3. **The conformance job runs on every PR and is required to merge.**
4. **A server staging deploy re-runs it.** The server's deploy fires a
   `workflow_dispatch` at the conformance workflow, with the new digest as its
   `digest` input; the client runs conformance on `main` against that digest.
   The server's tag-to-prod step refuses while that run is red (server ADR
   0029).
5. **Pure modules get node unit tests** — `ratings/`, `depth-risk/`, squad
   statistics, `import/`, `season/`, the migrations — **and four property
   suites** (fast-check), each one rule:
   - **Migrations:** any valid document at `schema_version` N migrates to one
     that passes the latest validators, deterministically. ADR 0003's frozen
     fixtures stay.
   - **Import merge:** re-importing the file just imported proposes no
     changes, and every proposal passes `validateBatch` and
     `validateSaveAfterBatch`.
   - **Advance Season + undo:** advance then undo restores the pre-advance
     save, keeping edits made in between.
   - **Depth slots:** any sequence of insert, reorder, remove and copy keeps
     ranks gap-free and never removes a player from the squad.
6. **Components in browser mode, journeys in Playwright.** Browser mode covers
   each component's keyboard contract and drag: the one select, the create
   form, the positions grid, depth-slot assignment, stars. Playwright covers a
   few whole journeys in local mode (new save → add players → assign slots →
   Advance Season → undo; import → review → commit; export → import) and
   signed-in journeys against the conformance stack.
7. **Signed-in Playwright journeys sign in through a token seam.** One module
   injects a test-issuer token in place of Kinde's sign-in. It is imported only
   behind a build-time constant, so other builds drop it, and **the prod build
   fails CI if its bundle contains the seam's marker string** — the pattern of
   server ADR 0015's local-storage flag.
8. **Real Kinde is covered by a staging smoke** after each merge deploy: sign up
   with an `<id>.resend.app` address, read the code through Resend's Receiving
   API (server ADR 0017), upload a local save, edit, sign out, delete the
   account. **A `v*` tag is refused unless main's latest staging smoke is
   green.**

   > **Amended 2026-12-30, planning sc-55.** This also replaces the smoke's
   > parts of the CI plan below.
   >
   > - **The tag is `client-v*`** (ADR 0011 §3), and it needs a green smoke for
   >   **the tagged commit**, not main's latest. A newer commit's smoke says
   >   nothing about the build being released.
   > - **The smoke runs after every staging deploy**, including one that ships
   >   only the server. When a merge deploys both, one smoke waits for both, so
   >   it never tests the new client against the old API.
   > - **A tag can override the smoke check.** An annotated tag with a non-empty
   >   `Smoke-Override: <reason>` trailer skips that check only, and the reason
   >   goes into the job summary. An outage at Kinde or Resend then can't hold
   >   back an urgent fix. A lightweight tag or an empty reason never overrides.
   > - **The smoke reaches staging with a Cloudflare Access service token**, as
   >   staging's client is behind Access. The token lives in CI's secret store.
   > - **Its last step always runs** and tries to delete the test account through
   >   the API with the test's own session. An account can still be left behind if
   >   sign-up fails partway or the API is down.
   > - **It also covers** a cancelled sign-in, which pins the storage key the
   >   Kinde SDK keeps `app_state` under, and the `email` claim (ADR 0026 §9).
   > - **It doesn't check ADR 0025 §6's timings.** Those are measured by hand.

The CI plan, whole:

| When | Runs |
|---|---|
| Every PR (all required) | lint + `svelte-check`; node unit + property suites; browser-mode components; conformance (both stores); Playwright local-mode and seam-signed-in journeys; prod build + seam-absent check; per-PR preview upload (ADR 0011) |
| Merge to `main` | deploy staging; real-Kinde staging smoke |
| Server staging deploy (`workflow_dispatch`) | conformance on `main` against the new digest |
| `v*` tag | prod deploy, refused unless the latest staging smoke is green |

## Consequences

- **Client CI pulls the image from the server's GHCR mirror**
  (`ghcr.io/thoross/fm-squad-planner-api`) with its own `GITHUB_TOKEN`, under
  a Read grant on the package (server ADR 0030). No long-lived key and no GCP
  access. A dispatched run uses its `digest` input; every other run resolves
  the mirror's `staging` tag to a digest once, then runs that digest.
- **The server image must accept a configurable issuer**, so the conformance
  job can point it at the test issuer. Build work on the server side.
- **Server ADR 0016's "Postgres 17 container" is stale**; the project runs 18.
- **Every PR pays container start-up time.** Accepted for a storage contract
  that never reaches `main` broken.
- **The token seam is an auth bypass in the codebase.** It is safe only while
  the bundle check holds; removing that check reopens the risk.
- **The staging smoke depends on Kinde, Resend and staging being up**, so a red
  smoke can be an outage, not a bug. It blocks a release, not a merge.

## Amended by

- **Server ADR 0029 (2026-11-14, client conformance gates prod)**: §4's
  `repository_dispatch` is now a `workflow_dispatch` with the digest as an
  input. A `repository_dispatch` would need a server-held credential with
  Contents: write on this repo; a `workflow_dispatch` needs only Actions: write,
  and its response returns the run ID the server's prod step checks. The
  conformance workflow therefore declares a `workflow_dispatch` trigger with a
  `digest` input. The server sends it with a GitHub App installed on this repo
  only.
- **Server ADR 0030 (2026-11-14, the client pulls from a GHCR mirror)**: the
  *Consequences* line on registry access no longer reads "Artifact Registry —
  workload identity federation". Artifact Registry bills pulls to GitHub's
  runners as internet transfer, so the server mirrors each staging image to a
  private GHCR package with its digest unchanged, and this repo pulls it with
  `GITHUB_TOKEN` (`packages: read`). Fork PRs get no access, which is accepted.
- **Server ADR 0035 (2026-12-17, conformance runs in the monorepo)**: the
  client and server now share one repo. §2's "the image staging runs, by digest"
  is now the server image CI builds from the same commit. §4 and the CI plan's
  "Server staging deploy (`workflow_dispatch`)" row no longer apply: a server
  change runs conformance in its own PR and on its merge to `main`, and the
  server's `server-v*` step checks that CI run. The *Consequences* line on the
  GHCR mirror no longer applies, and nothing pulls from a registry.
