# Verifying the Neon and GCP cost figures against primary sources

Research findings for `$FM_VAULT/Server Issues/server-half/issues/17-gcp-and-neon-cost-verification.md`.
Facts and citations only. This file decides nothing and provisions nothing; where a
figure contradicts ADR 0003 or ADR 0004, the contradiction is recorded in the final
section and left for a decision ticket.

- **Researched:** 2026-11-07. Every page below was read on that date; where a page
  carries its own "Last updated" line, that date is given too.
- **Sources:** `neon.com` (docs, FAQs, changelog, pricing) and `cloud.google.com`
  (product pricing pages, Free Program docs, billing docs, `gcloud` reference),
  plus `resend.com/docs` for the one Resend-side fact. Primary sources only.
- **Currency caveat:** Google's pricing pages render per-region tables through
  JavaScript. The figures below are the table variants served as the page default,
  which is `us-central1` (Iowa). Where a figure is region-sensitive this is flagged;
  the chosen region in ADR 0004 is `us-west1`.
- **Not verified by observation:** no Neon project, GCP project, Cloud Run service,
  secret or VM was created. Items marked **unverified by measurement** say what
  observation would settle them.

---

## Neon

### 1. Managed Better Auth's email path — can it send through Resend?

**Yes, by two distinct mechanisms, and Neon's docs name Resend explicitly in one of
them.** Both are supported; they are not alternatives to each other in capability
terms — they differ in who renders the email.

**Mechanism A — custom SMTP.** Managed Better Auth accepts a standard SMTP provider
configured per branch, with fields host, port, username, password, sender email and
sender name. Neon's own CLI example:

```bash
neon neon-auth config email-provider update --type standard \
  --host smtp.example.com --port 587 --username example_username \
  --password AbC123dEf --sender-email noreply@example.com --sender-name "Example App"
```

There is an equivalent Console path (**Settings → Better Auth → Custom SMTP
provider**) and an API path (`PATCH .../branches/{branch_id}/auth/email_provider`
with `{"type": "standard", ...}`).
Source: [Auth production checklist](https://neon.com/docs/auth/production-checklist)
(Neon, last updated 2026-10-09).

Those fields map exactly onto Resend's SMTP interface: **Host `smtp.resend.com`,
Port `25`, `465`, `587`, `2465` or `2587`, Username `resend`, Password
`YOUR_API_KEY`** — with 465/2465 implicit TLS and 25/587/2587 STARTTLS.
Source: [Resend — Send with SMTP](https://resend.com/docs/send-with-smtp).

Neither vendor documents the pairing, but both halves of the interface are
documented and they fit without adaptation. **Confirmed as supported by composition,
not by a vendor integration page.**

**Important limit on this mechanism:** "A custom SMTP provider uses your sender
address but still sends Neon's default email templates." Content and branding stay
Neon's. Same source.

**Mechanism B — webhooks, where the application sends the mail.** Managed Better
Auth fires two events, and subscribing to one makes Neon **skip its own send**:

| Event | Fires when | Without a webhook |
|---|---|---|
| `send.otp` | a verification code needs delivery | Neon sends the code via its default email |
| `send.magic_link` | a magic link **or password reset link** needs delivery | Neon sends the link via its default email |

"When you subscribe to either event, Managed Better Auth **skips its default email**
and calls your webhook handler instead. Your handler receives the code or link in the
payload and is responsible for sending it through Resend, SendGrid, Postmark, or any
email provider you choose."

The payload carries `event_data.otp_code` / `event_data.link_url` plus
`event_data.token`, the user's email, the link type (`sign-in`,
`email-verification`, `forget-password`) and an expiry. Neon's own worked example on
that page is **a handler that calls `resend.emails.send()`**, including detached-JWS
Ed25519 signature verification against
`${NEON_AUTH_BASE_URL}/.well-known/jwks.json` with headers `x-neon-signature`,
`x-neon-signature-kid` and `x-neon-timestamp`.
Source: [Customize emails](https://neon.com/docs/auth/guides/customize-emails)
(Neon, last updated 2026-09-16).

So the ticket's three-way question resolves as: **both** `smtp.resend.com` **and** a
`send.magic_link`-style webhook are available, and the choice is about template
ownership, not about whether Resend can be used at all.

**The shared sender is development-only — confirmed, and it is worse than "lower
deliverability."** The default shared SMTP provider is `auth@mail.myneon.app`, is
rate-limited, and:

- "**Verification links**: Require a custom email provider"
- "**Verification codes**: Work with shared or custom email providers"
- "**Password reset**: Works with shared or custom email providers"
- "The shared email provider (`auth@mail.myneon.app`) is suitable for development and
  testing."

Source: [Auth production checklist](https://neon.com/docs/auth/production-checklist).
A custom provider is item 2 of six on Neon's own production checklist. **A
link-bearing email — which includes magic-link sign-in — is not merely degraded on
the shared sender; it is unavailable.** That is the sharpest constraint for ticket 16.

### 2. Free-tier MAU limit, and the AWS-region restriction

**MAU: confirmed. 60,000 MAU per project on the Free plan.** "Managed Better Auth is
included in all Neon plans based on Monthly Active Users (MAU): **Free**: Up to
60,000 MAU per project." An MAU is "a unique user who authenticates at least once
during a monthly billing period."
Sources: [About Managed Better Auth](https://neon.com/docs/auth/about) (Neon, last
updated 2026-10-30); corroborated in the Free-plan table at
[What are the limits and quotas for Neon's Free plan?](https://neon.com/faqs/free-plan-limits-and-quotas)
(last updated 2026-11-03), which lists "Managed Better Auth — Up to 60,000 MAU per
project."

**AWS-region restriction: confirmed.** "Managed Better Auth is currently available
for AWS regions only. Azure support is not yet available." Two further exclusions
worth recording: "Managed Better Auth does not currently support projects with
IP Allow or Private Networking enabled."
Source: [About Managed Better Auth](https://neon.com/docs/auth/about).

This is consistent with ADR 0003's working assumption of `aws-us-west-2`; it means
that assumption is load-bearing rather than merely convenient.

### 3. Which auth methods are supported — the gap that mattered most

**Email sign-in is supported. Three separate email-based methods are, in fact,
supported, and OAuth is not the only option.** Neon's own support matrix:

| Plugin | Status |
|---|---|
| Email & password | ✅ Supported |
| Social OAuth (Google, GitHub, Vercel, Microsoft, Apple) | ✅ Supported |
| Email OTP | ✅ Supported |
| Magic Link | ✅ Supported |
| JWT | ✅ Supported |
| Admin | ✅ Supported |
| Phone Number | ✅ Supported |
| Open API | ✅ Supported |
| Organization | ⚠️ Partial |
| MFA | 🔜 Coming soon |

Source: [Managed Better Auth roadmap](https://neon.com/docs/auth/roadmap) (Neon, last
updated 2026-09-17).

Supporting detail: email verification exists but is **not enabled by default** —
"**Email verification is not enabled by default.** Since anyone can sign up for your
application, enabling email verification adds an important verification step"
([production checklist](https://neon.com/docs/auth/production-checklist), item 5).
Password reset and dedicated guides for email verification and magic link each exist.
Google is the only OAuth provider with shared development credentials; the rest need
your own OAuth app before launch (same source, item 4).

**So the feared gap does not exist, and nothing needs to be said loudly about email
sign-in.** The overview page's silence was silence, not absence. But see the next
paragraph, which is the finding that *does* need saying loudly, and which this item
surfaced on the way past.

**The architecture caveat, which is a bigger deal than the method list.** The same
roadmap page lists, under *Frameworks → On the roadmap*:

> Standalone frontend + backend · 🔜 Coming soon
>
> **Note: Standalone architectures.** Architectures where frontend and backend are
> separate deployments (for example, Create-React-App with a separate Node/Express
> backend) are not yet supported. Managed Better Auth uses HTTP-only cookies for
> secure session management, and these cookies cannot be securely shared between
> frontend and backend applications on different domains. We're actively working on
> this.

The supported-frameworks list is Next.js, Vite + React, React + React Router, and
React + TanStack Router. **SvelteKit is not on it, in either column.**

A newer Neon page contradicts the blanket reading of that note, and should be
preferred on recency and specificity. The [JWT plugin
guide](https://neon.com/docs/auth/guides/plugins/jwt) (Neon, last updated
**2026-11-05**) names as a first-class use case:

> **Separate frontend and backend domains:** Authenticating API requests from a
> domain different than your main application.

It documents the mechanism: `authClient.getSession()` returns the session JWT at
`data.session.token` (also emitted as a `set-auth-jwt` response header), signed
**EdDSA (Ed25519)**, expiring in **15 minutes**, verifiable against
`<YOUR_NEON_AUTH_URL>/.well-known/jwks.json` with `iss` and `aud` both set to the
*origin* of the auth URL. Custom claims are not supported. The page carries its own
warning that the JWT plugin "is **not** a replacement for session management in web
applications" and should be used "only ... when you specifically need to authorize
requests to services that cannot access the browser's cookie jar" — which is exactly
this project's shape.

It also records the residual browser-side problem: the SPA must reach the Neon auth
origin cross-site to get a session at all, needing
`fetchOptions: { credentials: 'include' }`, and "Cross-domain setups have further
limitations, notably **Safari ITP blocking third-party cookies**, with reverse-proxy
or shared-parent-domain workarounds." Separately, [Auth
troubleshooting](https://neon.com/docs/auth/troubleshooting) records that "Managed
Better Auth cookies default to `SameSite=Strict`", configurable via
`cookies.sameSite`, with `cookies.domain` also configurable
([Next.js Server SDK reference](https://neon.com/docs/auth/reference/nextjs-server)).

**Recorded conflict between two Neon pages:** the roadmap (2026-09-17) says
standalone frontend + backend is "not yet supported"; the JWT guide (2026-11-05) says
separate frontend and backend domains is a supported use case with a documented
token path. Both are vendor pages, so the rule "prefer the vendor page" does not
arbitrate. Reading them together, the honest synthesis is that the *SDK's
cookie-session integration* does not span two domains, while a *bearer-token* path
across two domains is documented and supported — and that a shared parent domain
(`app.example.com` / `api.example.com`) removes the Safari ITP exposure. **This is
not settled by documentation alone**; see the final section.

### 4. Storage, compute, project count and branches on the free plan

Every figure ADR 0003 and ADR 0004 used is **confirmed**, including the one that
third-party pages dispute.

| Resource | Free-plan allowance | ADR assumption |
|---|---|---|
| Projects | 100 | 100 — confirmed |
| Branches | 10 per project | 10 — confirmed |
| Compute | 100 CU-hours per project per month | 100 — confirmed |
| Autoscaling | up to 2 CU (≈8 GB RAM) | not stated |
| Scale to zero | after 5 min inactivity, **cannot be disabled** | confirmed |
| Postgres storage | **1 GB per project**, 20 GB across all projects | 1 GB / 20 GB — confirmed |
| Public network transfer | 5 GB per project per month | not priced in either ADR |
| Instant restore history | 6 hours, capped at 1 GB of change history | not stated |
| Manual snapshots | 1 | not stated |
| Managed Better Auth | up to 60,000 MAU per project | confirmed |
| Monitoring history | 1 day | not stated |
| Support | Community | not stated |

Sources: [What are the limits and quotas for Neon's Free
plan?](https://neon.com/faqs/free-plan-limits-and-quotas) (last updated 2026-11-03);
[Neon plans](https://neon.com/docs/introduction/plans); [Neon
Pricing](https://neon.com/pricing).

**The 0.5 GB claim is stale, not wrong.** Neon's changelog, [More storage for your
100 Free plan projects](https://neon.com/docs/changelog/2026-10-02) (2026-10-02):
"The Neon Free plan now gives you **1 GB of database storage per project, up from
0.5 GB**. Existing projects pick up the new limit automatically." The third-party
pages saying 0.5 GB were correct before 2026-10-02. ADR 0003's 1 GB is the current
figure. (For the same reason, note that the project count was 20 as recently as
2025-09-19 per [that changelog](https://neon.com/docs/changelog/2025-09-19) — the
free plan is moving, so these figures have a short shelf life.)

**What happens at each limit** (relevant because "free" here means "blocked", not
"billed"): CU-hours or transfer exhausted suspends the project's compute until the
next billing period and drops existing connections; storage over 1 GB in a project,
or 20 GB across all projects, fails writes that would increase storage; branch count
at 10 fails branch creation. "Neon does not bill overages on the Free plan" and
"None of these limits delete your data." Same FAQ page.

**One figure neither ADR priced: 5 GB of public network transfer per project per
month**, and exhausting it suspends compute. For a single-user app this is ample, but
it is a cliff, not a charge, and it is not in ADR 0003.

### 5. Scale-to-zero resume latency — **unverified by measurement**

Provisioning is out of scope, so no measurement was taken. **The number below is
Neon's, quoted, and the measured figure remains unknown.**

Neon's documented figure, consistent across four pages: **"Activation generally takes
a few hundred milliseconds."** The qualifiers matter more than the number:

- "if your Neon project has been idle for **more than 7 days**, you may experience a
  slightly longer activation time";
- "Postgres memory buffers are cold after a compute wakes up from the idle state,
  which means that **initial queries may take longer** until the memory buffers are
  warmed" — so the first *query*, not just the first *connection*, is slow;
- session context is lost on suspend: session `SET`s, in-memory statistics, temporary
  tables, prepared statements, advisory locks, `NOTIFY`/`LISTEN`.

Sources: [Compute lifecycle](https://neon.com/docs/introduction/compute-lifecycle)
(Neon, last updated 2026-09-16); [Connection latency and
timeouts](https://neon.com/docs/connect/connection-latency) (last updated
2026-11-04), which gives the same "typically takes a few hundred milliseconds ...
not counting other factors"; [Benchmarking latency in Neon's serverless
Postgres](https://neon.com/docs/guides/benchmarking-latency), which puts cold query
activation at "a few hundred milliseconds of latency".

Two incidental figures from the same pages that bear on ADR 0004's doubled cold
start: `sslnegotiation=direct` (needs a PostgreSQL 17 client, works against older
server versions through Neon's proxy) cut a worked `psql` connect-and-query from
**0.872s to 0.753s** in Neon's own example. And on the Free plan the 5-minute
suspend timeout **cannot be raised** — extending it up to 7 days, or lowering it to
1 minute, are paid-plan controls, as is disabling scale to zero entirely.

**What would settle it:** create a Neon project in `aws-us-west-2`, let the compute
go idle past the 5-minute timeout, then time (a) connect-only and (b) connect plus a
representative sign-in query, from inside a Cloud Run container in `us-west1` — not
from a laptop, since the laptop measures a different network path than the one ADR
0004 cares about. Repeat after a >7-day idle period to capture the documented worse
case. That is a provisioning task and belongs to the ticket that provisions.

---

## GCP

### 6. Secret Manager's free allowance, and whether disabled versions bill

**All three figures confirmed, the scoping confirmed, and the disabled-version
question answered — disabled versions do bill.**

The Free Tier table:

| Resource | Monthly free usage limit |
|---|---|
| Active secret versions | 6 versions |
| Access operations | 10,000 operations |
| Rotation notifications | 3 rotations |

With the footnote: "Monthly free usage limits are **aggregated across projects by
billing account** and reset every month; you are billed only for usage past the
monthly free usage limits."

And, decisively:

> A secret version is "active" when it's in any of these states: **Enabled and
> Disabled**

> **Destroyed secret versions — Free**

> Secret Manager does not bill for management operations including creating secrets,
> destroying secrets, or changing the state of secret versions.

Source: [Secret Manager pricing](https://cloud.google.com/secret-manager/pricing);
corroborated by [Free Google Cloud features](https://cloud.google.com/free/docs/free-cloud-features),
whose Secret Manager row lists the same 6 / 10,000 / 3.

**So ADR 0004's rule — destroy superseded versions rather than disabling them — is
correct and necessary.** Two refinements ADR 0004 does not mention:

1. **Billing is per active version *per location*, and prorated by time.** "Secret
   Manager bills monthly for the number of active secret versions **per location**.
   This is based on actual consumption. If you had a secret version that was active
   for only 2 days, you would be billed proportional to that usage... An
   **automatic** replication policy is billed as a single location." A secret with a
   user-managed replication policy into 3 locations counts its versions **three
   times**. Neon's worked example: 10 secrets × 3 locations × 5 versions = 150 active
   versions. **Use automatic replication, or the budget of 6 divides by the number of
   locations.**
2. **Prorating cuts both ways.** Because billing is by consumption rather than by
   headcount at month end, a brief seventh version during a rotation costs a fraction
   of a cent, not a month's charge. The rate above the free tier is $0.000082192 per
   version-hour (≈$0.06/version-month); access operations are $0.03 per 10,000 beyond
   the first 10,000; rotation notifications $0.05 each beyond 3.

### 7. Cloud Run's free tier for one always-reachable API service

**All four figures confirmed — but only for request-based billing, and that
qualification is new relative to ADR 0004.**

| Billing mode | Free tier per month |
|---|---|
| Services, **request-based** billing | CPU — first **180,000 vCPU-seconds**; RAM — first **360,000 GiB-seconds**; **2 million requests** |
| Services, **instance-based** billing | CPU — first **240,000 vCPU-seconds**; RAM — first **450,000 GiB-seconds**; *(no request allowance listed — requests are not billed in this mode)* |
| Jobs | 240,000 vCPU-s / 450,000 GiB-s |

Scoping: "The free tier usage is **aggregated across projects by billing account**
and resets every month; you are billed only for usage past the free tier. The free
tier is applied as a spending based discount using **Tier 1 pricing**." Figures are
quoted "based on us-central1 pricing"; "Cloud Run pricing depends on the selected
region."

Egress: "Outbound internet data transfer uses the **Premium Network Service Tier**
and is charged at Google Cloud networking pricing with a free tier of **1 GiB free
data transfer within North America per month**." Also free: transfer to Google Cloud
resources **in the same region**, and to Media CDN, Cloud CDN and Cloud Load
Balancing.

Source: [Cloud Run pricing](https://cloud.google.com/run/pricing). The Cloud Run row
of [Free Google Cloud features](https://cloud.google.com/free/docs/free-cloud-features)
states the request-based figures identically ("2 million requests", "360,000
GB-seconds of memory, 180,000 vCPU-seconds of compute time", "1 GB of outbound data
transfer from North America per month") and adds: "To learn about the Free Tier usage
limits for other billing configurations, see Cloud Run pricing."

**What billing mode and minimum instances change.** This is the part ADR 0004's
"comfortably above a single-user app's needs" glosses:

- **Request-based (the default):** "Cloud Run only charges for the CPU and memory
  allocated to an instance when: the instance is starting; the instance is gracefully
  shutting down (handling the `SIGTERM` signal); at least one request is being
  processed." Billable time runs from the first request to the end of the last,
  rounded up to 100 ms. For a near-idle app this is close to free by construction.
- **Minimum instances break that.** "If you set a minimum number of instances, you
  are also billed at a different 'idle' rate when these instances are not processing
  requests." Elsewhere: "instances kept warm using minimum instances" are charged,
  while "idle instances that are not minimum instances are not charged." A
  min-instances=1 service is billed ~continuously and will consume the free tier and
  then bill. **Setting min-instances to 1 to hide the Cloud Run cold start is not
  free**, which is worth knowing since ADR 0004 flags the doubled cold start as a
  problem and min-instances is the obvious fix.
- **Instance-based billing** bills "the entire lifetime of any Cloud Run container
  instances: from the time the container is started to when it is terminated, with a
  minimum of 1 minute" — a larger CPU/RAM free tier in exchange for always-on
  billing. Wrong mode for this app.
- Requests "are only billed when they reach the container after successfully being
  authenticated; requests denied by IAM policy are not billed."

Two wording details: the free egress is **1 GiB** on the pricing page and **1 GB** on
the Free Program page, and "**within** North America" versus "**from** North
America". Immaterial at this scale, recorded for honesty.

Also noted for ADR 0004's "Direct VPC egress, if a VPC is ever needed": the pricing
page confirms "Serverless VPC Access connectors **also charge for the compute**
required to run them", which is the asymmetry that ADR recorded.

### 8. Does an unrelated project share this billing account? — **not established here, by design**

`gcloud` is not installed on this machine and nothing was installed or provisioned,
so this is handed back as a checklist. What *is* established is the part that makes
the answer matter.

**(a) The allowances are scoped per billing account, aggregated across projects —
confirmed on four separate Google pages.** This is not an inference:

- Google Cloud Free Tier, generally: "there are monthly usage limits that are
  **calculated per billing account**. Any usage that exceeds the Free Tier usage
  limits is billed at standard rates."
  ([Free Google Cloud features](https://cloud.google.com/free/docs/free-cloud-features))
- Secret Manager: "aggregated across **projects** by **billing account** and reset
  every month." ([pricing](https://cloud.google.com/secret-manager/pricing))
- Cloud Run: "aggregated across **projects** by **billing account** and resets every
  month." ([pricing](https://cloud.google.com/run/pricing))
- Artifact Registry: "Pricing applies to **billing accounts, not individual Google
  Cloud projects**. For example, if your billing account is attached to multiple
  projects running Artifact Registry, the limit for the storage free tier is for
  total usage across all the attached projects."
  ([pricing](https://cloud.google.com/artifact-registry/pricing))
- Cloud Build: "**Each billing account** comes with 2,500 free build-minutes per
  month... Charges are accrued to the billing account associated with the Google
  Cloud console project that **initiated the build**."
  ([pricing](https://cloud.google.com/build/pricing))

So a second project on the same billing account genuinely does share every allowance
this topology depends on. ADR 0004 already says this; it is confirmed, and it holds
for Artifact Registry and Cloud Build too, which ADR 0004 did not cover.

**(b) Checklist for the author — four steps, none of them provisioning.**

1. **See which projects are attached.** Console: **Billing → Manage Billing Accounts
   → the "My projects" tab** gives "a table that lists all of your projects, and the
   associated billing account name and billing account ID. If a billing account isn't
   linked to a project, in the Billing account column, you see *Billing is
   disabled*." The other direction — one account, its projects — is **Billing →
   (choose account) → Account management**, where "linked projects are listed under
   *Projects linked to this billing account*". Viewing the first needs
   `resourcemanager.projects.get` on each project (Project Browser/Viewer/Editor/
   Owner); the second needs `billing.resourceAssociations.list` on the billing
   account (Billing Account Viewer / Costs Manager / Administrator).
   Source: [View the projects linked to a billing
   account](https://cloud.google.com/billing/docs/how-to/view-linked).
2. **Or, from a shell, once `gcloud` exists:**
   ```
   gcloud billing accounts list
   gcloud billing projects list --billing-account=ACCOUNT_ID
   ```
   `gcloud billing projects list` "lists all active projects, for the specified
   billing account id"; `--billing-account` is required and IDs are of the form
   `0X0X0X-0X0X0X-0X0X0X`.
   Source: [`gcloud billing projects
   list`](https://cloud.google.com/sdk/gcloud/reference/billing/projects/list).
3. **Decide on a second billing account.** It is warranted if, and only if, another
   project on the same account uses any of: Secret Manager active versions (budget 6
   — the tightest), Cloud Build build-minutes (2,500), Artifact Registry storage
   (0.5 GB), or Cloud Run CPU/RAM/requests. If the other project uses *none* of
   these, a separate billing account buys nothing. Note that the free tiers follow
   the billing account, not the project, so splitting accounts gives a **second full
   set** of allowances. Changing a project's billing account later is supported, with
   caveats about committed-use discounts that do not apply at this scale
   ([Enable, disable, or change billing for a
   project](https://cloud.google.com/billing/docs/how-to/modify-project)).
4. **Set the budget first.** ADR 0004's note that GCP budgets are alerts and not
   limits is unchanged by anything found here; a budget with alerts remains a
   precondition of using the account.

**What would settle the actual question:** step 1 or step 2, run by the author. One
screenshot or one command's output. This agent cannot and should not guess, and did
not look at the author's account.

### 9. Artifact Registry and Cloud Build free tiers — neither was priced in ADR 0004

**Artifact Registry.**

- **Storage:** free from 0 to **0.5 GiB-month**; above that, $0.000136986 per
  GiB-hour, i.e. **≈$0.10 per GiB-month**. Scoped per billing account across attached
  projects (quoted in item 8). The same price applies to regional and multi-regional
  repositories. The [Free Program
  page](https://cloud.google.com/free/docs/free-cloud-features) states it as "0.5 GB
  of storage per month".
- **Data transfer out — free for the path this project uses.** "Data moves within the
  same location (us-east1 to us-east1)" — **free**. Region → same-continent
  multi-region, and multi-region → same-continent region, are also free. Charged
  cases start at $0.01/GiB between US/Canada locations, $0.08/GiB between continents.
  Transfer **into** Google Cloud is free.
- Vulnerability scanning is billed separately when enabled.

Source: [Artifact Registry pricing](https://cloud.google.com/artifact-registry/pricing).

**Cloud Build.**

- "**Each billing account comes with 2,500 free build-minutes per month.**" The
  footnote: "This **promotional** free tier is for **`e2-standard-2`** machine types
  in the **default pool**, and the limit is **subject to change**."
- Paid rates: `e2-standard-2` (2 vCPU / 8 GB) **$0.006/min**; `e2-medium`
  $0.003/min; `e2-highcpu-8` $0.0156/min; `e2-highcpu-32` $0.0624/min.
- "Build-minutes are not incurred for the time that a build is **queued**."
- "Charges are accrued to the billing account associated with the Google Cloud
  console project that **initiated the build**."
- "The first **100 GB** [of SSD for the build VM] is free."
- "Network egress will be charged according to standard rates."

Source: [Cloud Build pricing](https://cloud.google.com/build/pricing). The
[Free Program page](https://cloud.google.com/free/docs/free-cloud-features) lists
"2,500 build-minutes per month for machine type `e2-standard-2`".

**Does a container-image workflow stay inside them? Yes on build-minutes, with a
caveat; no on storage without a cleanup policy.**

- **Build-minutes: comfortable.** 2,500 minutes is ~41 hours. A Node 26 TypeScript
  API image on `e2-standard-2` is a few minutes per build; even 100 builds a month at
  5 minutes is 500 minutes, a fifth of the allowance. Two cautions: builds on any
  machine type *other* than `e2-standard-2`, or in a *private* pool, are outside the
  promotional tier and bill from the first minute; and the tier is explicitly
  promotional and "subject to change", so it is not a durable guarantee the way the
  Always Free items are.
- **Storage: 0.5 GiB is the binding constraint, and it is small.** A Node runtime
  image is plausibly 150–400 MB compressed. Two or three retained tags fill the
  allowance, and ADR 0004 wants per-revision images plus whatever CI pushes per PR.
  Above 0.5 GiB the cost is trivial in absolute terms (~$0.10/GiB-month, so a few
  cents), but it is **not $0**, and ADR 0004's topology is chosen to sit at $0.
  **A cleanup policy on the repository, or a deliberate decision that a few cents a
  month is acceptable, is required; the "everything at $0" claim does not survive
  image retention by default.** Layer sharing between revisions mitigates this,
  since unchanged base layers are stored once — but a base-image bump invalidates
  that.
- **Image pulls cost nothing on the chosen layout**, because Cloud Run in `us-west1`
  pulling from an Artifact Registry repository in `us-west1` is "within the same
  location" and free. **Keep the repository in the same region as the Cloud Run
  service** — this is a $0-vs-not decision, not a latency preference.
- One cross-reference from the Cloud Run page, confirming the interaction: "If you
  deploy your source code or function to Artifact Registry and **exceed the Artifact
  Registry free tier usage, you will incur charges ... even when your use of Cloud
  Run falls within the free tier.**"

---

## Carried over (the all-GCP comparison)

### 10. Cloud SQL — `db-f1-micro`, the edition default, and the real cost

**`db-f1-micro` still exists for PostgreSQL on Enterprise edition — confirmed.** It
is documented as a current `--tier` value: "Used to specify a shared-core instance
(`db-f1-micro` or `db-g1-small`)", with the Console offering "Shared core or
Dedicated core".
Sources: [Create instances (PostgreSQL)](https://cloud.google.com/sql/docs/postgres/create-instance);
[Cloud SQL pricing](https://cloud.google.com/sql/pricing).

**`--edition=enterprise` is still required explicitly for PostgreSQL 16+ —
confirmed, and the reason is exactly as stated.**

> If you don't specify an edition when you create a primary instance using the gcloud
> CLI or the Cloud SQL Admin API, then the default Cloud SQL edition depends on the
> database version: **Cloud SQL Enterprise Plus edition (`ENTERPRISE_PLUS`):
> PostgreSQL 16, PostgreSQL 17, and PostgreSQL 18.** Cloud SQL Enterprise edition
> (`ENTERPRISE`): PostgreSQL 9.6 … 15.

> In the Google Cloud console, Cloud SQL **Enterprise Plus edition is selected by
> default** when you create a new primary instance.

> Note: If the database version for your instance is PostgreSQL 16 or later, then the
> default Cloud SQL edition is Enterprise Plus.

Enterprise Plus offers only N2 / C4A / C4 machine series — no shared-core tiers — so
a `db-f1-micro` request on PostgreSQL 16+ without `--edition=enterprise` has no valid
machine type. The docs give the shortcut: "alternatively, you can use the `--tier`
flag if you choose `db-f1-micro` or `db-g1-small` as the machine type."
Source: [Introduction to Cloud SQL
editions](https://cloud.google.com/sql/docs/postgres/editions-intro).

**Cost of the smallest correctly-configured instance** (region as served,
`us-central1`; `us-west1` may differ):

| Component | Rate | Monthly |
|---|---|---|
| `db-f1-micro` (shared vCPU, 0.6 GiB RAM), non-HA | $0.0105 / hour | ~$7.67 |
| 10 GB SSD storage | per Cloud SQL storage rates | ~$1.70 |
| **Total** | | **~$9.37** |

Instance pricing "applies only to shared-core instances" and is "charged for every
second that the instance is running (the activation policy is set to `ALWAYS`)" —
i.e. **no scale-to-zero**. HA doubles it ($0.021/hour). And the footnote ADR 0003
relied on: "**Shared CPU machine types (`db-f1-micro` and `db-g1-small`) are not
covered by the Cloud SQL SLA.**" Committed use discounts do not apply to instance
prices. Note also extended-support charges ($0.018/hour for `db-f1-micro`, Year 1–2)
once a major version reaches EOL — a real cost on a long-lived hobby instance.
Source: [Cloud SQL pricing](https://cloud.google.com/sql/pricing).

**ADR 0003's "~$9.40/mo for the smallest correctly-configured instance" is
confirmed** to the cent, on the default region's rates.

### 11. Is an in-use external IPv4 on the always-free `e2-micro` billed? — **settled from a primary source; no billing report needed**

**Yes. It is billed, at $0.005/hour ≈ $3.65/month, and only one hour per month is
free.** The recent third-party reporting is correct and the ticket's premise about
Google's page is no longer true.

From Google's own networking price list:

| Item | Price (USD) |
|---|---|
| Static and ephemeral IP addresses **in use on standard VM instances** | **$0.005 / 1 hour, per 1 month / account** |
| Static and ephemeral IP addresses in use on preemptible and Spot VM instances | $0.0025 / 1 hour |
| Static and ephemeral IP addresses used by Cloud NAT | $0.005 / 1 hour |
| Static and ephemeral IP addresses **attached to forwarding rules**, or used as a public IP for a Cloud VPN tunnel | **No Charge** |
| Static IP address (**assigned but unused**) | $0.01 / 1 hour |

> **Free Tier.** Both static and ephemeral IP addresses assigned to standard VM
> instances are offered with a free tier. **This free usage is limited to one hour per
> month per account.**

Also: "There is no charge for static or ephemeral **internal** IP addresses", and
"You are **not** charged for external **IPv6** address ranges that are assigned to
subnets or for external IPv6 addresses that are assigned to VM instances."

Source: [All networking pricing](https://cloud.google.com/vpc/network-pricing)
(section *External IP address pricing*).

$0.005 × 730 hours = **$3.65/month**, less the one free hour — $3.645. An `e2-micro`
is billed whether running or stopped for a *static* address ("Google Cloud considers
a static external IP address as in use if it is associated with a VM instance whether
the instance is running or stopped"); an *ephemeral* address is only in use "when the
associated VM instance is running", and is released on stop or delete.

**And the premise behind the conflict has evaporated.** The Compute Engine entry on
[Free Google Cloud features](https://cloud.google.com/free/docs/free-cloud-features)
now reads, in full: "1 non-preemptible `e2-micro` VM instance per month in one of the
following US regions: Oregon `us-west1`, Iowa `us-central1`, South Carolina
`us-east1`; 30 GB-months standard persistent disk; 1 GB of outbound data transfer
from North America to all region destinations (excluding China and Australia) per
month." **It makes no claim about a free external IP address.** Neither does
[VM instance pricing](https://cloud.google.com/compute/all-pricing). So as of
2026-11-07 there is no vendor-versus-third-party conflict left to adjudicate: the
vendor pages and the third-party reporting agree, and whichever Google page once said
otherwise no longer does.

**No billing report is required to settle this.** The IPv6-is-free line also means
the $3.65 is avoidable rather than inherent — an IPv6-only `e2-micro` would not incur
it — but that is a design note for whoever revisits the all-GCP option, not a figure.

---

## Corrections that change a decision

Nine of the eleven items came back confirmed. These are the ones that did not, or
that add a constraint the ADRs do not carry.

1. **Managed Better Auth's supported-architecture note contradicts the shape of this
   project — and no cost figure caused it.** ADR 0003 adopts Managed Better Auth;
   ADR 0004 puts the API on its own domain, with the client a separate SPA. Neon's
   [roadmap](https://neon.com/docs/auth/roadmap) lists "Standalone frontend +
   backend" as *coming soon*, states that session cookies "cannot be securely shared
   between frontend and backend applications on different domains", and lists no
   SvelteKit support in either column. The newer [JWT
   guide](https://neon.com/docs/auth/guides/plugins/jwt) (2026-11-05) contradicts the
   blanket reading, naming separate frontend/backend domains as a supported use case
   with a documented 15-minute Ed25519 bearer-token path and JWKS verification.
   **Which ADR claim this affects:** not a cost claim at all — it lands on ADR 0003's
   adoption of Managed Better Auth and on ADR 0004's consequence that "06's
   bearer-token question survives in form but not in detail." **How:** the
   bearer-token question is now the load-bearing one, not a detail, and it is
   answered by the JWT plugin rather than by a cookie. The residual risks are the
   browser→auth-origin cross-site cookie (Safari ITP; mitigated by a shared parent
   domain such as `app.` / `api.` under one domain, which makes ticket 15's domain
   layout a correctness decision rather than a cosmetic one), `SameSite=Strict`
   defaults needing an override, SvelteKit being unlisted, and custom JWT claims
   being unsupported. **This does not re-open the choice of Neon and this file does
   not propose to** — but it is a real finding for tickets 06, 15 and 16, and it
   deserves its own ticket rather than a footnote.

2. **The shared sender cannot send verification links at all — not merely "with worse
   deliverability".** ADR 0003 says ticket 16 "loses the 'Supabase as SMTP sender'
   half of its two-codepaths choice entirely — Managed Better Auth's email path needs
   its own research." **How this sharpens it:** Neon's [production
   checklist](https://neon.com/docs/auth/production-checklist) states that
   verification *links* **require** a custom email provider, while verification
   *codes* work on the shared sender. So magic-link sign-in is not available on the
   default configuration. Ticket 16 is therefore not optional polish before launch:
   either Resend is wired up (custom SMTP or webhook) or the product ships with
   codes, not links. Both mechanisms are confirmed available, and Neon's own worked
   example uses Resend, so the *research* half of ticket 16 is now done.

3. **Cloud Run's free tier figures in ADR 0004 are the request-based ones, and
   min-instances voids the premise.** ADR 0004 states 2M requests / 180,000 vCPU-s /
   360,000 GiB-s / 1 GB North American egress without qualification. **Confirmed —
   for request-based billing.** Instance-based billing has different allowances
   (240,000 / 450,000) and bills the whole instance lifetime. **How this changes a
   decision:** ADR 0004 lists "cold starts now sit in the request path twice" as a
   consequence and leaves it unresolved. The obvious mitigation — minimum instances —
   is explicitly billed ("you are also billed at a different 'idle' rate when these
   instances are not processing requests"), so **the latency fix and the $0 goal are
   in direct conflict**, and ADR 0004 does not say so. Whoever addresses the cold
   start must choose between them.

4. **Artifact Registry's 0.5 GiB storage allowance is the tightest real constraint in
   the GCP half, and ADR 0004 priced neither it nor Cloud Build.** ADR 0004 lists
   "a Dockerfile, Artifact Registry, Cloud Build or equivalent CI" as new
   infrastructure surface with no figures. **Confirmed figures:** Artifact Registry
   0.5 GiB-month free then ≈$0.10/GiB-month, per billing account; Cloud Build 2,500
   build-minutes/month free on `e2-standard-2` in the default pool, per billing
   account, explicitly *promotional* and *subject to change*. **How this changes a
   decision:** build-minutes are a non-issue, but **a Node image workflow will exceed
   0.5 GiB of image storage within a handful of retained tags**, so the "whole
   topology sits at $0" claim requires an image cleanup policy to hold. It also makes
   **co-locating the Artifact Registry repository with the Cloud Run service in
   `us-west1` a $0-vs-billed decision**, since same-location pulls are free and
   cross-region pulls are $0.01/GiB.

5. **Secret Manager's allowance of 6 divides by replication locations, and prorates
   by time.** ADR 0004 says "6 active secret versions ... per billing account — and
   versions that are merely disabled still count; only destroyed ones are free."
   **Both halves confirmed verbatim** ("active" = Enabled *or* Disabled; destroyed
   versions free; limits aggregated across projects by billing account). **What it
   adds:** billing is per active version **per location**, and a user-managed
   replication policy into 3 locations triples the count — so **automatic replication
   is effectively mandatory** to keep the budget at 6 rather than 2. Conversely,
   because charges are prorated by consumption, a brief overlap during rotation costs
   fractions of a cent, which loosens the rotation procedure ADR 0004 implies.

6. **The e2-micro external IP is billed — the all-GCP alternative in ADR 0003 was
   understated.** ADR 0003 calls self-hosted Postgres on the always-free `e2-micro`
   "genuinely free". **It is not:** an in-use external IPv4 on a standard VM is
   $0.005/hour ≈ **$3.65/month**, with exactly one free hour per month, and Google's
   Free Tier page no longer claims an IP is included. **Which claim falls:** ADR
   0003's "Genuinely free" for that alternative. **How much it matters:** it narrows
   the gap to Cloud SQL's ~$9.37 rather than closing it, so the alternative is still
   rejected for the stated reasons (the author becomes the DBA on 1 GB of RAM with no
   SLA) — but the word "free" should be struck. IPv6-only would avoid the charge.

7. **Neon's free plan includes a 5 GB/project/month public network transfer cap that
   ADR 0003 does not mention, and exhausting it suspends compute.** Not a billing
   risk — Neon does not bill Free-plan overages — but a *downtime* risk of the same
   kind ADR 0003 rejected Supabase for ("an idle project is not slow, it is down").
   At single-user scale it will not bind; it belongs in the ADR's figure list for
   completeness.

8. **ADR 0003's and ADR 0004's remaining figures are confirmed as written, with
   dates:** 100 projects, 10 branches per project, 1 GB storage per project / 20 GB
   total, 100 CU-hours per project per month, scale-to-zero at 5 minutes and not
   disableable on Free, 60,000 MAU per project, Managed Better Auth AWS-only, Secret
   Manager 6 / 10,000 / 3 per billing account with disabled versions counting,
   Cloud Run 2M / 180,000 / 360,000 / 1 GB, Cloud SQL `db-f1-micro` at ~$9.37/mo with
   no SLA, and `--edition=enterprise` still needed for PostgreSQL 16+. **The 0.5 GB
   storage figure from third-party pages is stale, not wrong** — Neon raised it to
   1 GB on 2026-10-02 — so ADR 0003 is right and the secondary sources were right
   about an earlier month. Related: the Free plan went from 20 projects to 100 within
   the last fourteen months, so every Neon figure here should be re-read rather than
   trusted if this file is still being consulted in six months.

9. **One figure remains unverified by measurement: Neon's scale-to-zero resume
   latency.** Neon documents "a few hundred milliseconds", longer after 7+ days idle,
   with cold Postgres buffers slowing the first queries beyond the first connection.
   ADR 0004 already says "both are sub-second in the normal case ... and this has not
   been measured", so no claim falls — but it is still not measured, and it cannot be
   without provisioning. The observation that would settle it: time an idle-compute
   connect and a representative sign-in query from a Cloud Run container in
   `us-west1` against a Neon project in `aws-us-west-2`, once after a 5-minute idle
   and once after a 7-day idle.
