# How Resend integrates with Supabase Auth

Research findings for [[Server Issues/server-half/issues/03-resend-supabase-integration]].
Facts and citations only — the integration-shape decision is taken separately.

- **Researched:** 2026-11-07
- **Sources:** Supabase docs (supabase.com/docs), Resend docs (resend.com/docs),
  react.email docs. Primary sources only; no secondary write-ups.
- **Currency caveat:** Resend's REST API is **unversioned** — "there is no
  versioning system yet", with calendar-based versioning via headers "planned
  for the future"
  ([api-reference/introduction](https://resend.com/docs/api-reference/introduction)).
  Supabase docs pages carry no version or last-reviewed date, so currency
  cannot be confirmed beyond "as served on 2026-11-07". Everything below marked
  **version-sensitive** is a number or behaviour that can move without a
  version bump.
- **Repo convention:** the repo had no existing research directory, so this is
  the first file under `docs/research/` (alongside the pre-existing
  `docs/agents/`).

---

## 1. The headline answer: the rate limit

**Yes, the built-in sender's limit lifts — but it becomes *configurable*, not
unlimited, and either integration shape lifts it equally.**

| | Built-in sender | Custom SMTP configured | Send Email hook configured |
|---|---|---|---|
| Who may receive | Only addresses on the project's **organization team** (others fail with "Email address not authorized") | Anyone | Anyone |
| Emails/hour | **2 per hour**, project-wide | **30 per hour** default, adjustable | Adjustable |
| Adjustable? | No | Yes, Authentication → Rate Limits | Yes, Authentication → Rate Limits |
| Delivery SLA | None; "best-effort and intended for non-production use", and the limit "can change without notice" | Resend's | Resend's |

Exact quotes:

- Built-in: "Currently this value is set to 2 messages per hour."
  ([auth-smtp](https://supabase.com/docs/guides/auth/auth-smtp))
- On exceeding it: Auth returns `429` with code `over_email_send_rate_limit`
  and message `email rate limit exceeded`. "To send to any address and raise
  the limit, set up custom SMTP or the Send Email hook. You can then change the
  email limit in **Authentication > Rate Limits**." (Supabase Auth
  rate-limits/email docs)
- After custom SMTP: "a low rate-limit of 30 messages per hour is imposed", and
  "You can adjust this limit on the Rate Limits configuration page"
  ([auth-smtp](https://supabase.com/docs/guides/auth/auth-smtp))
- Rate-limits table: "Emails sent by Supabase Auth — project scope — 2 per hour
  with the built-in provider — configurable with custom SMTP or the Send Email
  hook."
  ([rate-limits](https://supabase.com/docs/guides/auth/rate-limits))

**What does *not* lift, in either shape** — these are separate limits and
custom SMTP does not touch them
([rate-limits](https://supabase.com/docs/guides/auth/rate-limits)):

| Limit | Scope | Default | Configurable |
|---|---|---|---|
| Signup / recover / resend / magiclink / otp | IP | 30 per 5 min | Yes |
| OTP or magic link per user | User | 60-second wait between requests | Yes (`max_frequency`) |
| Signup confirmation per user | User | 60-second wait | Yes |
| Password reset per user | User | 60-second wait | Yes |
| `verify` endpoint | IP | 30 per 5 min | Yes |
| Token endpoint (password, refresh, PKCE) | IP | 150 per 5 min | Yes |

So the per-user 60-second resend floor and the per-IP signup limit remain in
both shapes. **Not documented:** whether the configurable email limit has an
upper bound. The docs say only "Set the limit to a value that fits your use
case." Treat the ceiling as unknown. *(version-sensitive: 2/hr, 30/hr, and all
the above defaults)*

Independently, Resend's own ceiling applies in both shapes: **10 requests per
second per team**, shared across all API keys, with higher limits available on
request ([api-reference/introduction](https://resend.com/docs/api-reference/introduction)).
Resend states SMTP rate limits are "the same as the API"
([send-with-smtp](https://resend.com/docs/send-with-smtp)). Plan quotas:
Free is 3,000/month and **100/day**, 3 domains; Pro $20 is 50,000/month with no
daily limit, 10 domains ([pricing](https://resend.com/pricing)).
*(version-sensitive: pricing and quotas)*

---

## 2. Shape A — Resend as Supabase Auth's custom SMTP sender

### What it requires

Settings, from Resend's own Supabase page
([send-with-supabase-smtp](https://resend.com/docs/send-with-supabase-smtp)):

| Field | Value |
|---|---|
| Host | `smtp.resend.com` |
| Port | `465` (Resend's Supabase page); `25`, `465`, `587`, `2465`, `2587` all supported |
| Username | `resend` (literal) |
| Password | a Resend API key |
| Sender email / name | required by Supabase; must be on a **verified domain** |

Encryption by port: 465 and 2465 are implicit TLS (SMTPS); 25, 587 and 2587 are
STARTTLS ([send-with-smtp](https://resend.com/docs/send-with-smtp)).
Supabase's own Management API example uses port `"587"`
([auth-smtp](https://supabase.com/docs/guides/auth/auth-smtp)).

Prerequisites Resend states: an API key **and a verified domain**. "After you
click Save, Supabase sends all of its emails through Resend."

Configurable via dashboard, the Management API
(`PATCH /v1/projects/{ref}/config/auth` with `smtp_host`, `smtp_port`,
`smtp_user`, `smtp_pass`, `smtp_admin_email`, `smtp_sender_name`), or
`config.toml` under `[auth.email.smtp]` (`host`, `port` — local default `2500`
—, `user`, `pass`, `admin_email`, `sender_name`)
([cli/config](https://supabase.com/docs/guides/cli/config)).

### What it gives

- Supabase keeps owning verification, password reset, magic link, email change,
  reauthentication, and the **security-notification** emails (password changed,
  email changed, sign-in method linked/removed, verification method
  added/removed — each sent only if enabled at project level)
  ([auth-email-templates](https://supabase.com/docs/guides/auth/auth-email-templates)).
  Those notification emails are a real, free-of-charge benefit this shape keeps
  and shape B must reimplement.
- No application code on the mail path at all. Nothing to deploy, no secret in
  the API layer, no hook endpoint to keep up.
- Templating: Supabase's Go-template editor, variables
  `{{ .ConfirmationURL }}`, `{{ .Token }}`, `{{ .TokenHash }}`,
  `{{ .SiteURL }}`, `{{ .RedirectTo }}`, `{{ .Data }}`, `{{ .Email }}`, plus
  per-template `{{ .NewEmail }}`, `{{ .OldEmail }}`, `{{ .Provider }}`,
  `{{ .FactorType }}`. Go Templates support conditionals.

### What it forecloses / costs

- **Templates in version control is awkward, not impossible.** Dashboard
  editing for hosted projects; `config.toml` + local HTML files
  (`[auth.email.template.<type>]` with `subject` and `content_path`, for
  `invite`, `confirmation`, `recovery`, `magic_link`, `email_change`) for local
  and self-hosted; and the Management API `mailer_subjects_*` /
  `mailer_templates_*_content` keys for scripting. The CLI config page says only
  "You can edit this file to change the settings for your locally running
  project" and does not claim it reaches hosted projects
  ([cli/config](https://supabase.com/docs/guides/cli/config)). The **Branching**
  docs do say `config.toml` syncs to remote branches, with `[remotes.<name>]`
  blocks carrying a `project_id`, and show a `[remotes.production]` example —
  so templates *can* be version-controlled and pushed, but only by adopting
  Supabase Branching
  ([branching/configuration](https://supabase.com/docs/guides/deployment/branching/configuration)).
  Note the same page: `encrypted:` interpolation covers
  `auth.email.smtp.pass` but **not** host or user, which need `env()`.
- **Only the five/eleven auth templates exist.** There is no template for
  "your account was deleted" or "your export is ready". Supabase's SMTP sender
  is reachable only through auth events; it is not a general mail API.
- **No attachments, ever.** Supabase sends a template-rendered body; nothing in
  the template system attaches a file.
- **Link-prefetch hazard is Supabase's to own.** The docs warn that security
  scanners can consume `{{ .ConfirmationURL }}` before the user clicks,
  yielding "Token has expired or is invalid"; the documented workaround is to
  use `{{ .Token }}` with a custom confirmation page, or build a custom link
  from `{{ .TokenHash }}`. They also say to **disable** Resend's open/click
  tracking, because providers that rewrite links break Supabase's links
  ([auth-email-templates](https://supabase.com/docs/guides/auth/auth-email-templates)).
- **Default link is fragment-based**, so a server route cannot read the session
  from it; the documented fix is a `{{ .TokenHash }}` link to a server endpoint
  that calls `verifyOtp` — relevant because the client and API are separate
  deployments.
- **Resend SMTP has no server logs.** "Resend does not provide SMTP server logs
  for debugging"; you contact support. Sent mail still appears in Resend's
  emails table ([send-with-smtp](https://resend.com/docs/send-with-smtp)).

### Flow coverage

Email verification ✅ · password reset ✅ · account deletion ❌ · data export ❌

---

## 3. Shape B — the application sends via Resend's API

Two sub-shapes, which are different things and should not be conflated.

### B1 — Send Email hook (Supabase still orchestrates; you send)

- Config: Auth Hooks in the dashboard. Either a **Postgres function**
  `send_email(event jsonb) returns jsonb`, or an **HTTPS endpoint**. Supabase's
  own example for the HTTPS case calls Resend
  ([send-email-hook](https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook)).
- **Available on the Free plan.** The Auth Hooks availability table lists
  Before User Created, Custom Access Token, Send SMS and **Send Email** as
  Free-and-Pro; only MFA Verification and Password Verification are
  Teams/Enterprise ([auth-hooks](https://supabase.com/docs/guides/auth/auth-hooks)).
  *(version-sensitive)*
- **No SMTP needed.** Behaviour table: Email Provider enabled + hook enabled →
  the hook sends and SMTP is not used. Email Provider must stay **enabled** or
  email signups are disabled.
- Payload: `user` (id, email, `user_metadata`, `identities`) and `email_data`
  (`token` — a 6-digit code —, `token_hash`, `redirect_to`,
  `email_action_type`, `site_url`, `token_new`, `token_hash_new`, `old_email`,
  `old_phone`, `provider`, `factor_type`). `email_action_type` covers `signup`,
  `invite`, `magiclink`, `recovery`, `email_change`, `email`,
  `reauthentication`, and the `*_notification` types for password, email,
  phone, identity link/unlink and MFA factor changes.
- **Trap, documented:** with Secure Email Change on, the hash fields are
  *swapped* for backward compatibility — `token_hash_new` pairs with `token`
  and the **current** address; `token_hash` pairs with `token_new` and the new
  address.
- Security: Standard Webhooks signing, secret in the form
  `v1,whsec_<base64>`, generated in the dashboard; verify the raw body with a
  Standard Webhooks library. The Postgres example does **not** verify.
- **Hard constraints on the API layer** ([auth-hooks](https://supabase.com/docs/guides/auth/auth-hooks)):
  - HTTP hooks "should complete within **5 seconds**", and that budget covers
    retries. Only `429` and `503` are retryable, max three retries at 2s
    back-off, and only with a non-empty `retry-after` header — in practice one
    retry fits.
  - Payload cap **20KB**, sent uncompressed.
  - All responses, errors included, must carry a JSON `Content-Type` or Auth
    returns a 500. `200`/`202`/`204` proceed; `400` and `403` are treated as
    500s.
  - Postgres hooks get **2 seconds** and errors are not retryable.
  - So a synchronous `POST https://api.resend.com/emails` inside the hook must
    fit a ~5s end-to-end budget. Supabase's own Postgres example instead
    *queues* into a `job_queue` table drained by `pg_cron` every minute — i.e.
    Supabase itself demonstrates the async pattern when latency matters.

### B2 — `generateLink` (the application orchestrates entirely)

`supabase.auth.admin.generateLink({ type, email, ... })` generates links and
OTPs "to be sent via a custom email provider"; types are `signup`, `invite`,
`magiclink`, `recovery`, `email_change_current`, `email_change_new`, with
optional `password`, `data`, `redirectTo`, `newEmail`
([auth-admin-generatelink](https://supabase.com/docs/reference/javascript/auth-admin-generatelink)).
It does not send mail itself. Requires a `service_role` key, hence server-side
only — which the separate API deployment already is. **Not documented:**
whether `generateLink` consumes the project email rate limit, and the shape of
its returned `data`. Verify empirically before relying on either.

### What shape B requires on Resend's side

`POST https://api.resend.com/emails`, `Authorization: Bearer re_...`,
`Content-Type: application/json`
([send-email](https://resend.com/docs/api-reference/emails/send-email)):

- Required: `from` (display name allowed: `Acme <x@example.com>`), `to`
  (**max 50**), `subject`. Optional: `cc`, `bcc`, `reply_to`, `html`, `text`
  (auto-generated from HTML if omitted), `react` (Node SDK only), `headers`,
  `attachments`, `tags`, `template`, a scheduling field (natural language or
  ISO 8601), a topic field.
- `Idempotency-Key` header: unique per request, expires after 24 hours, max 256
  characters. **Directly useful** for an at-least-once hook that may retry.
- Response on success: `{ "id": "<uuid>" }`.
- Attachments: `content` (buffer or base64), `filename`, `path` (a hosted URL),
  content type inferred from filename, content ID for inline images. **Limit 40
  MB per email, measured after base64 encoding.**
- Templates: `template: { id, variables }`, must be **published**; cannot be
  combined with `html`/`text`/`react` (validation error); variable keys
  letters/numbers/underscore up to 50 chars, values strings up to 2,000 chars;
  `FIRST_NAME`, `LAST_NAME`, `EMAIL`, `UNSUBSCRIBE_URL` are reserved; a missing
  variable used in the HTML fails the call.
- Tags: `name`/`value`, ASCII letters/numbers/underscore/dash, max 256 each.

### Templating in shape B

Three options, all first-party:

1. **React Email** — "Brought to you by Resend", MIT, components written as
   React/TypeScript in your codebase and converted to an HTML string with
   `render` before sending ([react.email/docs](https://react.email/docs/introduction)).
   This is the only option that puts templates in the repo as ordinary
   reviewable source. With the Node SDK the `react` field skips the manual
   render.
2. **Resend hosted templates** — authored in the dashboard's no-code editor, or
   from React Email / plain HTML files, or via API, SDK, CLI or MCP. Dashboard
   keeps a full version history; must be published; referenced by id with a
   `variables` map ([templates/introduction](https://resend.com/docs/dashboard/templates/introduction)).
   **Not documented:** whether templates can be synced from a Git repo as the
   source of truth.
3. Inline `html`/`text` in the application.

### What shape B forecloses / costs

- Supabase's template editor goes unused, as the ticket anticipated.
- The security-notification emails (password changed, email changed, etc.) must
  be handled by the hook's `*_notification` action types or dropped.
- A Resend API key becomes a secret in the API deployment, and mail delivery
  becomes application code with its own failure modes, retries and
  observability — Resend webhooks (delivery, open, bounce, click, with
  verification and event replay "when your endpoint missed an event") exist for
  this ([webhooks/introduction](https://resend.com/docs/dashboard/webhooks/introduction)).
- B1 inherits the 5s/20KB/retry constraints above as *API-layer shape
  requirements*, not suggestions.

### Flow coverage

Email verification ✅ · password reset ✅ · account deletion ✅ · data export ✅

---

## 4. Which of the four v1 flows actually send mail, and what each needs

| Flow | A Supabase auth event? | Covered by shape A? | What it actually needs |
|---|---|---|---|
| **Email verification** | Yes — `signup` / `confirmation` | Yes | One templated link or OTP. Mind the prefetch hazard and the fragment-vs-server-route problem. |
| **Password reset** | Yes — `recovery` | Yes | One templated link or OTP. |
| **Account deletion** | **No** | **No** | Nothing in Supabase Auth sends mail on deletion. `auth.admin.deleteUser(id, shouldSoftDelete?)` requires `service_role`; the reference page does not state that any email is sent, and no deletion template exists in the template catalogue. Whatever confirmation or receipt the author wants is **application mail**. |
| **Data export** | **No** | **No** | Likewise no auth event, no template. And the payload matters — see below. |

**This is the decisive structural fact: two of the four flows cannot be served
by shape A at all.** Supabase's SMTP sender is reachable only through auth
events; it is not a general-purpose mail API. So the application needs a Resend
API path for deletion and export **regardless** of which shape wins for
verification and reset. The real choice is therefore *"Resend twice, two
codepaths"* (A for auth, API for the other two) versus *"Resend once, one
codepath"* (B for all four).

### Data export, specifically

The ticket's suspicion holds up. Both delivery mechanisms are available only in
shape B:

- **Attachment:** Resend supports `attachments` with `content` (buffer/base64)
  *or* `path` (a hosted URL), capped at **40 MB after base64 encoding**
  ([send-email](https://resend.com/docs/api-reference/emails/send-email)).
  Base64 inflates by ~33%, so the practical ceiling on raw export JSON is
  roughly 30 MB. Given the design note's per-user storage cap ambition
  ("generous enough that no real user meets it"), a JSON export of every save
  plausibly fits — but that is an inference, not a documented fact.
- **Signed link:** `storage.from(bucket).createSignedUrl(path, expiresIn)`
  returns a time-limited URL, with `{ download: true }` to force a download
  ([storage-from-createsignedurl](https://supabase.com/docs/reference/javascript/storage-from-createsignedurl)).
  **Not documented:** any maximum for `expiresIn`.

Either way the mail is composed by the application. Nothing in Supabase's
template system can carry an attachment or a freshly minted signed URL.

---

## 5. Domain verification on Resend

What Resend documents
([domains/introduction](https://resend.com/docs/dashboard/domains/introduction),
[add-domain](https://resend.com/docs/dashboard/domains/add-domain)):

- You must "add and verify at least one domain" before sending; it must be a
  domain you own, not a shared or public one.
- Records: DKIM and SPF as `TXT` plus `MX` or `CNAME`, which "must match exactly
  what Resend generated" — copy them from the domain's **Records** tab. The
  docs deliberately do not publish fixed values, so the exact records are
  per-domain and only visible after adding it. **Do not proxy the CNAMEs**
  (Cloudflare's orange cloud) or verification will not complete.
- **Region** is chosen per domain; pick the one closest to most recipients.
- **Return-Path** defaults to `send.<domain>` and a custom subdomain can be set.
- **Timing:** verification "often completes within 15 minutes" of the records
  going in; DNS can take up to 72 hours; past 72 hours use "Restart
  verification". Resend's `dns.email` tool checks record visibility.
- **DMARC is optional**, a post-verification trust step, not a verification
  requirement. BIMI likewise optional. TLS enforcement and open/click tracking
  are post-verification toggles.
- **Subdomains are recommended, emphatically**: send from e.g.
  `notifications.example.com` rather than the root, to isolate sending
  reputation and signal intent. Several subdomains may sit under one root, but
  **each must be added and verified individually**.
- All one-off work, except that each new subdomain is its own one-off.
- Domain count is a plan limit, not a hard cap: Free 3, Pro 10, Scale 1,000,
  with a +100 add-on at $20/mo ([pricing](https://resend.com/pricing)).
  *(version-sensitive)*

### The three options, mechanically (no recommendation — that's ticket 15)

| Option | What it involves on Resend's side |
|---|---|
| **Reuse the other project's verified domain** | Nothing. It is already verified; send `from` any address at it — "You can send and receive from any address at the domain." Zero DNS work, zero new domain slot. Cost is reputational and presentational coupling between two unrelated projects, and Resend's own advice (isolate reputation per sending subdomain) argues against it. |
| **New subdomain of an already-verified root** | A new domain entry, its own DKIM/SPF records at the subdomain, its own region choice, its own verification wait (~15 min to 72 h), its own domain slot. The root's existing verification does **not** carry down — the docs are explicit that each subdomain is configured and verified individually. |
| **A fresh root domain (plus, per Resend's advice, a subdomain under it)** | Everything above, plus registration and nameserver setup outside Resend. If the advice is followed, it is really two entries (or one subdomain entry under a root you control) and two slots' worth of thinking. |

**Not documented:** whether a domain verified under one Resend *team* can be
used by another. The docs only say a domain already used by another team can be
"claimed" to transfer it. Since the author has one account, this is moot here.

---

## 6. Local and preview environments

- **Local:** the Supabase CLI runs **Mailpit** and captures everything sent
  locally. Default URL `http://localhost:54324`; `supabase status` prints it.
  "No email leaves your machine, so you can send to any address. Local Auth has
  no hourly email limit." Local Auth throttles one email per address per second
  by default, changed via `max_frequency` under `[auth.email]`. Email
  confirmation is off by default locally (`enable_confirmations = false`).
  (Supabase local-development / testing-auth docs.)
  - Consequence: **in shape A, local development needs no Resend credentials at
    all** — Mailpit intercepts the SMTP traffic. In shape B the hook or the
    application is the sender, so local mail either hits Resend for real or
    needs its own stub; Mailpit does not intercept an outbound HTTPS call to
    `api.resend.com`. This is a genuine, under-appreciated cost of shape B.
- **Preview / staging:** Resend's test addresses let a protected preview
  exercise the full path without real delivery —
  `delivered@resend.dev`, `bounced@resend.dev` (SMTP 550 5.1.1),
  `complained@resend.dev`, `suppressed@resend.dev`, with `+label` suffixes
  supported on the first three. **These count against your sending quota**
  ([send-test-emails](https://resend.com/docs/dashboard/emails/send-test-emails)).
  Against the Free plan's 100/day that is a real constraint.
  - **Not documented:** anything about `onboarding@resend.dev` and who it may
    send to. The ticket's question of whether previews *should* send real email
    is a policy call the docs do not answer; what they do establish is that a
    non-delivering option exists, and that a preview branch can carry its own
    SMTP/auth config via `[remotes.<branch>]` in `config.toml`.

---

## 7. What Resend's current API imposes on the API layer's shape

Only relevant in shape B, but then non-negotiable:

1. **A 5-second budget** for an HTTP Send Email hook, retries included — which
   points at either a fast direct send or an enqueue-then-drain design
   (Supabase's own Postgres example uses `pg_cron`, draining every minute).
2. **JSON `Content-Type` on every response, errors included**, or Auth returns
   a 500.
3. **Standard Webhooks signature verification** on the hook endpoint, with the
   secret stored as `v1,whsec_<base64>`.
4. **`Idempotency-Key`** on Resend sends (24-hour window, 256 chars) to make
   hook retries safe.
5. **Resend's 10 req/s per team**, shared with any other project using the same
   Resend account — worth knowing given the account already serves another
   project.
6. **`service_role` key** server-side only for `generateLink` and
   `admin.deleteUser`.
7. **Resend is unversioned**; pin SDK major versions and expect behaviour, not
   contracts, to be the stable surface.

---

## 8. Where the documentation does not answer the question

Stated plainly, so the decision does not rest on inference:

- No documented **upper bound** on Supabase's configurable email rate limit.
- Whether **`generateLink` consumes** the project email rate limit, and what
  fields its `data` returns.
- Whether Supabase **`config.toml` auth/template settings reach a hosted
  project without adopting Branching**. The CLI config page claims local only;
  the Branching page claims remote sync. These are not reconciled.
- Whether Resend **hosted templates can be synced from a Git repo** as the
  source of truth (as opposed to pushed via API/CLI).
- Whether `attachments`, `tags`, scheduling and `template` work **over SMTP** —
  Resend's SMTP page covers idempotency, custom headers and rate limits, and is
  silent on the rest. (Moot for shape A, since Supabase would not use them.)
- Whether **`auth.admin.deleteUser` sends any email** — the reference page does
  not say, and no deletion template exists, so the practical answer is almost
  certainly no, but it is not stated.
- Any **maximum `expiresIn`** for a Supabase Storage signed URL.
- Restrictions on **`onboarding@resend.dev`**.

---

## 9. Source index

Supabase:
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/auth/rate-limits
- https://supabase.com/docs/guides/auth/auth-hooks
- https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook
- https://supabase.com/docs/guides/auth/auth-email-templates
- https://supabase.com/docs/guides/cli/config
- https://supabase.com/docs/guides/deployment/branching/configuration
- https://supabase.com/docs/reference/javascript/auth-admin-generatelink
- https://supabase.com/docs/reference/javascript/auth-admin-deleteuser
- https://supabase.com/docs/reference/javascript/storage-from-createsignedurl
- Supabase local-development / testing-auth docs (Mailpit), retrieved via the
  Supabase docs search API

Resend:
- https://resend.com/docs/send-with-supabase-smtp
- https://resend.com/docs/send-with-smtp
- https://resend.com/docs/api-reference/introduction
- https://resend.com/docs/api-reference/emails/send-email
- https://resend.com/docs/dashboard/domains/introduction
- https://resend.com/docs/dashboard/domains/add-domain
- https://resend.com/docs/dashboard/templates/introduction
- https://resend.com/docs/dashboard/webhooks/introduction
- https://resend.com/docs/dashboard/emails/send-test-emails
- https://resend.com/pricing

React Email:
- https://react.email/docs/introduction
