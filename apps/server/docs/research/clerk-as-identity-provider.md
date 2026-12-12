# Clerk as the identity provider

Research findings for `$FM_VAULT/Server Issues/server-half/issues/21-research-clerk.md`,
one of six candidate studies behind the identity-provider re-decision (ticket 27).
Facts and citations only. This file decides nothing; it answers the seven-item shared
rubric and the candidate-specific angles so the six candidates can be laid side by side.

- **Researched:** 2026-11-08. Every page below was read on that date. Clerk's docs
  pages do not carry a visible "Last updated" line, so the read date is the only date
  available for most of them; where a page is dated (changelog entries), the date is given.
- **Sources:** `clerk.com` only — its documentation, its Backend API reference and its
  pricing page — except for the one community SDK, whose primary source is its own
  repository and documentation site (`github.com/wobsoriano/svelte-clerk`,
  `svelte-clerk.netlify.app`). That exception is flagged wherever it is used, because
  Clerk's own docs explicitly disclaim it.
- **Deliberately excluded:** `clerk.com/articles/*` and `clerk.com/blog/*`. These are
  on Clerk's domain but are marketing explainers, not documentation, and several
  carry figures the docs do not. Where only an article asserts something, it is
  recorded as **not settled by documentation**.
- **Not verified by observation:** no Clerk application was created, no DNS record
  added, no webhook received and no token verified. Items marked **unverified by
  measurement** say what observation would settle them.

---

## Summary against the rubric

| # | Item | Verdict |
|---|---|---|
| 1 | Separate frontend / backend registrable domains | **Favourable.** Documented and supported. No satellite domain, no shared registrable domain between SPA and API. One shared-domain requirement exists but it binds the SPA and Clerk's own Frontend API, not the SPA and our API. |
| 2 | The foreign-key cascade | **Favourable on origination, unfavourable on the cascade itself.** Users live in Clerk, so the FK target is gone. Deletion can originate in our API via `DELETE /v1/users/{user_id}`. Webhooks are at-least-once, Svix-signed, replayable — and explicitly **not ordered**. |
| 3 | Client SDK maturity | **Mixed.** No first-party Svelte or SvelteKit SDK. First-party vanilla JavaScript SDK exists and fits an SPA. SvelteKit support is one community package, Svelte 5 ready, which assumes a server. |
| 4 | Email sign-in and the sender | **Favourable with a caveat.** Email+password and email codes and **email links** are all on the free plan. Resend can be the sender via a per-template opt-out plus a webhook — but writing the mail yourself and custom email templates are adjacent, and template customisation is Pro-only. |
| 5 | Free tier and the cliff | **Very favourable on volume, has a non-volume cliff.** 50,000 Monthly Retained Users free. The first charge is triggered by a *feature*, not by scale — most plausibly removing "Secured by Clerk" branding, at $25/mo. |
| 6 | The exit path | **Favourable on data, no self-host.** Self-serve CSV export including hashed passwords, included on every plan. No documented self-hosting option. |
| 7 | GCP interaction | **Clean.** No documented coupling to a GCP billing account or quota. One secret in Secret Manager, one public webhook route on Cloud Run. |

---

## Item 1 — Separate frontend and backend domains

**This is the decisive item, and Clerk's answer is favourable.**

### The documented topology

Clerk's request-authentication overview distinguishes two cases
([Request Authentication overview](https://clerk.com/docs/request-authentication/overview),
read 2026-11-08):

- **Same origin** — the session token is included automatically in a cookie, so
  requests to same-origin endpoints are authenticated by default.
- **Cross origin** — the token must be passed manually as a Bearer token in the
  `Authorization` header, obtained from `getToken()` (React's `useAuth()`) or
  `Clerk.session.getToken()` (plain JavaScript).

The "Making authenticated requests" guide says the same thing: if "the request is made
from a different origin," you "must manually pass the session token in the
`Authorization` header," and "the session token needs to be passed as a Bearer token
in the Authorization header"
([Making authenticated requests](https://clerk.com/docs/guides/development/making-requests),
read 2026-11-08).

**Caveat on the worked example, recorded rather than smoothed over.** Both pages
illustrate the cross-origin case with a client on `foo.com` calling a server on
`api.foo.com` — a *subdomain*, not a different registrable domain. Neither page
states that other domain arrangements also count. The pages use the word "origin"
throughout and never say "registrable domain", and by the browser's own definition
`foo.com` → `example.org` is no less cross-origin than `foo.com` → `api.foo.com`.
So the mechanism plainly covers our case; what is missing is a worked example that
*names* our case. **Not settled by documentation:** an explicit sentence saying the
API may be on an unrelated registrable domain. What would settle it: standing up a
development instance, serving the SPA from one domain and the API from another, and
observing `authenticateRequest()` accept the bearer token.

### The mechanism, named

- **Which token crosses:** the Clerk **session token**, a JWT, as
  `Authorization: Bearer <token>`.
- **Lifetime: 60 seconds.** "The session token lives in the `__session` cookie on
  your app's domain and expires after 60 seconds"
  ([How Clerk works — overview](https://clerk.com/docs/guides/how-clerk-works/overview),
  read 2026-11-08). The JWT-templates page gives the same default from the other
  direction: token lifetime "Default is 60 seconds", and allowed clock skew
  "Default is 5 seconds", which sets `nbf`
  ([JWT templates](https://clerk.com/docs/guides/sessions/jwt-templates), read 2026-11-08).
- **Refresh flow:** Clerk's frontend SDK refreshes the token **on a 50-second
  interval** by calling the Frontend API's `/tokens` endpoint, using the long-lived
  `HttpOnly` `__client` cookie which is "set on the FAPI domain, not your app's
  domain" (How Clerk works — overview, read 2026-11-08). The refresh is therefore
  invisible to our API: it happens entirely between the SPA and Clerk.
- **Algorithm: RS256.** The manual-verification guide's example names `RS256` as the
  algorithm "used to sign the token", and instructs you to verify that the token's
  algorithm has the expected value
  ([Manual JWT verification](https://clerk.com/docs/guides/sessions/manual-jwt-verification),
  read 2026-11-08). The tokens-and-signatures page also shows `RS256` in its example
  JWT header ([Tokens and signatures](https://clerk.com/docs/guides/how-clerk-works/tokens-and-signatures),
  read 2026-11-08). **Caveat:** both are examples, not a normative statement that
  Clerk signs session tokens with RS256 and only RS256. Neither page says so in prose.
- **How our API verifies it:** fetch the public key from one of three documented
  sources — the Backend API JWKS endpoint `https://api.clerk.com/v1/jwks`, the
  instance's Frontend API URL with `/.well-known/jwks.json` appended, or the JWKS
  public key on the dashboard's API keys page — then verify algorithm, signature,
  `exp`, `nbf` and `azp` (Manual JWT verification, read 2026-11-08). Alternatively
  `clerkClient.authenticateRequest()` performs all of it
  ([clerkClient overview](https://clerk.com/docs/reference/backend/overview),
  read 2026-11-08), or `verifyToken()` with a `jwtKey` for networkless verification
  ([verifyToken()](https://clerk.com/docs/reference/backend/verify-token), read 2026-11-08).
- **`azp` is mandatory in practice.** The `azp` claim must equal one of our permitted
  origins, and the docs warn that leaving `authorizedParties` unset "can open your
  application to CSRF attacks" (Manual JWT verification, read 2026-11-08). So the
  SPA's origin must be listed in our API's verification config — which is a line of
  configuration, not a domain constraint.
- **Cookie requirements: none on the API side.** The bearer path carries no cookie,
  so our API needs no cross-site cookie, no `SameSite=None`, no credentialed CORS.

### Is a satellite domain required? No.

Satellite domains exist to **share an authentication session across several
*frontend* domains** — `example-site.com` and `example-site-admin.com` — where the
primary domain holds auth state, satellites read it, and users sign in only on the
primary. The page describes satellite support for frontend applications (Next.js,
TanStack Start, Nuxt, and other React frameworks without server rendering) and
**does not address APIs on a different domain at all**
([Authentication across different domains](https://clerk.com/docs/guides/dashboard/dns-domains/satellite-domains),
read 2026-11-08).

Our API is not a second sign-in surface; it never calls the Frontend API and never
needs the `__client` cookie. It only verifies a JWT. So satellites do not apply.
This matters for cost as well as correctness: **satellite domains require a paid plan
in production** (same page), and are priced at **$10/mo each**
([Pricing](https://clerk.com/pricing), read 2026-11-08). Not needing them keeps us on
the free plan.

### Is the handshake required? No.

The handshake is a redirect flow for **server-rendered** apps: "Server-to-server
requests cannot include browser cookies, as cookies are stored by the browser," so
the server redirects the browser to the Frontend API, the browser sends `__client`,
and the Frontend API issues a fresh session token (How Clerk works — overview, read
2026-11-08). A client-side SPA holding a token from `getToken()` never enters this
flow. **If the client repo's ticket 13 chooses server-rendered SvelteKit, this
becomes relevant** — the handshake would then sit between the client's server and
Clerk, still not between the client and our API.

### The one shared-domain requirement — and why it does not bind us

There **is** a same-registrable-domain requirement in Clerk's production model, but
it is in a different place than the question assumes. In production the Frontend API
is "a subdomain of your own domain (for example, `clerk.example.com`)", reached by a
CNAME, so that the `__client` cookie is same-site with respect to the app and the
50-second refresh works (How Clerk works — overview, read 2026-11-08; CNAME-or-proxy
requirement in [Deploy to production](https://clerk.com/docs/guides/development/deployment/production),
read 2026-11-08 — that page defers the exact records to the dashboard's Domains page).

So the pairing that must share a registrable domain is **the SPA and Clerk's Frontend
API**, which is satisfied for free by pointing `clerk.<spa-domain>` at Clerk. Our API
is outside that pairing entirely. Two further notes from the same pages:

- The `__session` cookie "is scoped to your app's exact domain and isn't shared
  across subdomains"; to pass the session across subdomains you send it in a header
  instead. Clerk's answer to the cross-domain problem is the header in both cases.
- By default the Frontend API accepts cross-origin requests from any subdomain of
  the root domain, and Clerk recommends restricting that with a subdomain allowlist
  (Deploy to production, read 2026-11-08).
- Production keys (`pk_live_`/`sk_live_`) only work with the configured production
  domain, and requests from non-standard ports fail origin validation
  ([Using production keys in local development](https://clerk.com/docs/guides/development/troubleshooting/using-production-keys-in-development),
  read 2026-11-08). A consequence for *local development against production keys*,
  not for the deployed topology.

**Does `allowed_origins` need to list our API?** No — it lists *client* origins. The
instance-level `allowedOrigins` is documented for "browser-like stacks" such as Chrome
extensions, Electron and Capacitor, which have non-HTTP origins
([The Backend Instance object](https://clerk.com/docs/reference/backend/types/backend-instance),
read 2026-11-08; [Deploy a Chrome Extension to production](https://clerk.com/docs/guides/development/deployment/chrome-extension),
read 2026-11-08). Clerk's docs do not state whether an ordinary HTTPS SPA needs an
entry. **Not settled by documentation**; a development instance would settle it in
minutes. Worth noting positively: that these non-HTTP, wholly unrelated origins are
a documented, supported client shape is strong indirect evidence that the bearer-token
model does not care what registrable domain the caller sits on.

### Contrast with the trigger

The conflict in Neon's pages that opened this re-decision has no counterpart here.
Clerk's pages are consistent with each other on this topology: the overview, the
making-requests guide and the how-it-works page all describe the same bearer-token
mechanism, and none of them lists separate frontend and backend domains as a roadmap
item. The gap is a missing *example*, not a contradiction.

---

## Item 2 — What it does to the foreign-key cascade

### Where the user record lives

In Clerk, outside our Postgres. This is the structural cost: ADR 0001 and ADR 0002
make the user row a foreign-key target with `on delete cascade`, and ADR 0003 named
users-inside-Postgres as Managed Better Auth's load-bearing property. Clerk forfeits
it. The cascade becomes application code, which is exactly what ticket 26 exists to
decide provider-agnostically.

### Can deletion originate in our own API? Yes.

`DELETE /v1/users/{user_id}` on `https://api.clerk.com`, authenticated with the
instance **secret key** as a Bearer token, returning a deleted-object payload with a
`deleted` flag (200), or 401 / 404. The JavaScript wrapper is
`clerkClient.users.deleteUser(userId): Promise<User>`
([deleteUser()](https://clerk.com/docs/reference/backend/user/delete-user), read 2026-11-08;
[Backend API — Users](https://clerk.com/docs/reference/backend-api/tag/Users), read 2026-11-08).
Clerk's user-management guide states both routes — Backend API directly or the SDK
method ([Users](https://clerk.com/docs/guides/users/managing), read 2026-11-08).

**This is the favourable half of item 2.** Our API can own the deletion transaction:
delete our own rows, then call Clerk, or call Clerk and then delete our rows. We are
not forced to wait for a webhook to learn that a user is gone. The webhook becomes a
backstop for deletions that originate in Clerk's own hosted Account Portal rather
than the primary mechanism.

Note the docs' own example route checks `auth()` before deleting and returns 401
otherwise; that is the example's protection, not a documented requirement of the
method. Authorising "user may delete only themselves" is our code's job.

### Webhook guarantees for `user.deleted`

From [Webhooks overview](https://clerk.com/docs/guides/development/webhooks/overview)
(read 2026-11-08):

- **Delivery: at-least-once.** Clerk retries each event until the endpoint returns a
  `2xx` "or the retries run out." Duplicates can arrive, so handlers must be
  idempotent.
- **Ordering: explicitly not guaranteed.** Events may arrive out of sequence — a
  `user.updated` can arrive before its `user.created`. Recommended handling: skip
  repeated `svix-id` values, compare `updated_at` before writing, upsert rather than
  insert, and fetch current state from the Backend API when order matters.
- **`user.deleted` specifically** is called out as a deleted-object payload with **no
  `updated_at` field**, so the top-level `timestamp` must be used for the
  compare-before-write pattern. This is the one event-specific guarantee the page
  gives, and it is a warning rather than a reassurance.
- **Retry schedule: not in Clerk's docs.** The page says Svix uses "a set schedule"
  and defers to Svix's own retry documentation for current values. **Not settled by
  Clerk's documentation** — and under primary-sources-only that figure belongs to
  Svix, not Clerk. Recording it as a dependency rather than importing a number.
- **Signature verification:** webhooks are signed by Svix; Clerk ships a
  `verifyWebhook` helper, and the payload "should be treated as unsafe until
  verified." Requests can additionally be restricted to Svix's webhook IP ranges.
- **Replay:** supported from the dashboard's Webhooks page — resend a single message,
  all failed messages since the first failure in a date range, or all *missing*
  messages since that point. This is a real operational recovery path for a
  scale-to-zero Cloud Run service that was cold or erroring.
- **Event catalogue:** the full list lives in the dashboard's Event Catalog tab, not
  in the docs. **Not settled by documentation** without an account; `user.deleted` is
  confirmed to exist only by its appearance as the page's worked example.

### What this means for the cascade

The shape Clerk supports is: **deletion originates in our API, synchronously**, with
the webhook as an out-of-order, at-least-once, replayable backstop. That is a
materially better position than webhook-only, and it narrows ticket 26's problem from
"reconstruct a cascade from an unordered event stream" to "make one idempotent
reconciliation path for the minority case." It does not restore the foreign key.

---

## Item 3 — Client SDK maturity

### Svelte 5 / SvelteKit: no first-party SDK

Clerk's SDK reference lists its first-party SDKs — frontend: Next.js, React, Expo,
TanStack React Start, React Router, Android, Astro, Chrome Extension, Electron, iOS,
**JavaScript**, Nuxt, Vue; backend: Express, C#, Fastify, Go, Java, PHP, Python, Ruby
on Rails — and lists Svelte only under **community-maintained** SDKs, as
`svelte-clerk`, "a community adapter for SvelteKit", linking
`github.com/wobsoriano/svelte-clerk`
([SDK References](https://clerk.com/docs/reference/overview), read 2026-11-08).

Clerk disclaims support for these: its SDK-development guide states the team has no
official support system for community developers, pointing maintainers to a Discord
channel ([SDK development overview](https://clerk.com/docs/guides/development/sdk-development/overview),
read 2026-11-08). So Svelte support is at the same tier as Neon's — Neon's Managed
Better Auth roadmap lists no SvelteKit at all; Clerk lists a community package. Both
are short of first-party.

### What `svelte-clerk` actually is

From the package's own primary sources (`github.com/wobsoriano/svelte-clerk` README
and `svelte-clerk.netlify.app`, read 2026-11-08) — **not Clerk's docs, and Clerk
explicitly disclaims it; the README itself says the package is "unofficial and not
affiliated with Clerk"**:

- **Svelte 5: supported.** SvelteKit 2 and SvelteKit 3; SvelteKit 3 requires the
  Clerk environment variables declared in `src/env.ts`. Examples use Svelte 5 syntax
  (`$props()`, `Snippet`). The project advertises pre-built components, runes, and
  authentication/users.
- **It assumes a server.** The quickstart creates `hooks.server.ts` exporting
  `handle = withClerkHandler()`, exposes `event.locals.auth()` in server loaders and
  actions, and passes initial state through `+layout.server.ts` returning
  `buildClerkProps(locals.auth())`. Install is `npm install svelte-clerk`, with
  `PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`.
- **No SPA mode is documented.** Neither the README nor the quickstart mentions
  `adapter-static`, SPA mode, or a client-only path. It does ship a `<Show>`
  component for client-side `signed-in`/`signed-out` gating, but the documented
  happy path is server-backed.
- **Not stated anywhere I could read:** the Clerk core version it tracks, and its
  maintenance status. **Not settled by documentation**; what would settle it is the
  repository's commit and release history and its `package.json` peer range.

**The consequence for us, and it is sharp.** The client is currently a static SPA
(`adapter-static`, `ssr = false`), per ADR 0004's note. The *one* SvelteKit package
for Clerk is built around a SvelteKit server. For today's client shape the right
Clerk SDK is therefore the **first-party vanilla JavaScript SDK**, `@clerk/clerk-js`,
installed by npm or loaded from Clerk's CDN, whose quickstart shows only browser code
— an `index.html` and a `main.js` that mounts components, with no backend code
([JavaScript quickstart](https://clerk.com/docs/js-frontend/getting-started/quickstart),
read 2026-11-08; [ClerkJS overview](https://clerk.com/docs/reference/javascript/overview),
read 2026-11-08). The quickstart does not *state* that no server is needed, but it
shows none. **Unverified by measurement.**

This makes Clerk's Svelte story contingent on the client's open ticket 13: static SPA
→ first-party `@clerk/clerk-js` with hand-rolled Svelte wiring; server-rendered
SvelteKit → the community `svelte-clerk` with its idiomatic integration and its
support disclaimer. Either way there is a documented path, which is more than the
trigger found for Managed Better Auth.

### Node 26 server SDK, ESM, TypeScript

`@clerk/backend` is the framework-agnostic server package, exposing
`createClerkClient()` and `authenticateRequest()`; the overview notes you usually do
not install it directly because a framework SDK bundles a `clerkClient` instance
(clerkClient overview, read 2026-11-08). **Clerk's docs page does not state a Node.js
version requirement, module format, or bundled TypeScript types** — examples are
written in TypeScript, which implies types but does not document them, and nothing
addresses container runtimes. **Not settled by documentation.** What would settle it:
the package's own `package.json` on npm (`engines`, `exports`, `types`), which is the
primary source for all three and was out of scope for a Clerk-pages-only read. Flagged
because Node 26 is this repo's target and a stated `engines` range is the only honest
answer.

---

## Item 4 — Email sign-in and the sender

### Sign-in methods on the free plan

The Hobby (free) plan's sign-in methods are listed as usernames, passwords, **email
codes**, **email links**, sign-in tokens, Web3 wallets and waitlist mode. SMS codes,
passkeys, biometric sign-in and custom password requirements are **not** included
([Pricing](https://clerk.com/pricing), read 2026-11-08).

So: **email-and-password — yes, free. Email OTP ("email codes") — yes, free.
Verification *links* ("email links") — yes, free.** That is a direct improvement on
the finding ticket 17 recorded against Neon's shared sender, which cannot send
verification links at all.

### Can Resend be the sender?

**Yes, by a documented opt-out-and-send-it-yourself mechanism — not by custom SMTP.**

Each email template has a **"Delivered by Clerk"** setting. With it on, Clerk "will
deliver your emails using its own email service provider (ESP)." To handle delivery
yourself, you "toggle this setting off", and then "will need to listen to the
`emails.created` webhook and extract the necessary info from the event payload."
The SMS path mirrors it with `sms.created`
([Email and SMS templates](https://clerk.com/docs/guides/customizing-clerk/email-sms-templates),
read 2026-11-08).

The payload contains both the message Clerk would have sent, usable as-is, and the
metadata needed to compose our own — including the `otp_code` for verification-code
mails (Webhooks overview, read 2026-11-08). Since the payload carries the rendered
message, a verification **link** survives the hand-off: we forward the body Clerk
rendered. **Unverified by measurement** — the pages describe the payload's contents
but I have not seen one.

So the integration shape is: Clerk emits `emails.created` → our Cloud Run API verifies
the Svix signature → our API calls Resend. Resend is reached through our own code, so
there is no vendor-to-vendor integration to configure and no shared-sender limitation
to inherit. That is a cleaner answer than the Supabase-as-SMTP-sender half that
ADR 0003 said ticket 16 loses.

**Three caveats worth carrying into ticket 16:**

1. **Per-template only.** "There is currently no way to disable Clerk's email and SMS
   delivery for all templates at once" (Email and SMS templates / Webhooks overview,
   read 2026-11-08). Every template we want Resend to send must be toggled
   individually, and a template added by Clerk later defaults to Clerk's ESP.
2. **Plan interaction, unresolved.** The templates page "doesn't mention pricing or
   plan tiers", while the pricing page lists **custom email templates** as Pro-only
   and absent from Hobby. Whether the "Delivered by Clerk" *toggle* is itself gated,
   or only template *content* editing is, **cannot be settled from these two pages**.
   This is the one place where Clerk's own pages leave a decision-relevant gap.
   What would settle it: opening the Email templates page on a free Hobby instance
   and observing whether the toggle is enabled. **This is worth settling before
   ticket 16 commits**, because if the toggle is Pro-gated then Resend-as-sender
   costs $25/mo and the free tier only sends Clerk-branded mail from Clerk's ESP.
3. **Name conflict between two Clerk pages, recorded rather than resolved.** The
   Email and SMS templates page names the webhook **`emails.created`** (plural). The
   webhooks overview and a dated changelog entry name it **`email.created`**
   (singular) — the changelog of 2026-10-26 says emails Clerk used to deliver "still
   trigger the `email.created` webhook, with `delivered_by_clerk` set to false"
   ([Test email addresses no longer receive email](https://clerk.com/changelog/2026-10-26-test-email-addresses-no-longer-receive-email),
   dated 2026-10-26, read 2026-11-08). Both pages were read on 2026-11-08. The
   dashboard's Event Catalog would settle which string to subscribe to. Trivial in
   substance, but it is the same species of defect as the Neon conflict that opened
   this re-decision, so it is recorded with dates rather than guessed at.

On deliverability generally, Clerk maintains a troubleshooting page
([Email deliverability](https://clerk.com/docs/guides/development/troubleshooting/email-deliverability),
read 2026-11-08); and a custom domain — which is what lets mail come from our domain
rather than Clerk's — is listed as **included on Hobby** (Pricing, read 2026-11-08).

---

## Item 5 — Free tier and the cliff

### The unit is not an MAU

Clerk's pricing page bills on **Monthly Retained Users (MRU)** and states outright
that "Clerk bills on retained users, not monthly active users (MAU)". The definition:
"A Monthly Retained User is a user who visits your app in a given month at least one
day after signing up," and "Users are not counted as active unless they sign in again
after their first 24 hours." A user who signs up and never returns is never billed
(Pricing, read 2026-11-08).

This is a genuinely more generous unit than MAU, and it matters for a side-by-side
comparison: a candidate quoting "10,000 MAU" and Clerk quoting "50,000 MRU" are not
on the same axis, and the gap is wider than the numbers suggest.

### The free plan — Hobby

Free, no credit card. From the pricing page (read 2026-11-08):

- **50,000 MRUs per app**; above that you must upgrade.
- **Unlimited applications**, up to **3 dashboard seats**.
- **Custom domain: included.**
- **Full data exports: included.**
- Sign-in methods as listed in item 4; **up to 3 social connections** (not a
  criterion here).
- **"Secured by Clerk" branding remains.**
- **No MFA**, no passkeys, no biometric sign-in, no custom password requirements.
- **No custom email templates.**
- **Session lifetime fixed at 7 days**; no custom session duration, no simultaneous
  sessions.
- Up to **5 impersonations**; brute-force prevention and basic protections, but no
  user bans and no blocklist.
- **Application logs: 1-day retention.**
- Machine auth: API keys (1,000 creations / 100,000 verifications per month) and M2M
  tokens (2,500 creations / 100,000 verifications per month).
- **Support: community Discord only**; email support covers billing, registration and
  abuse only.

### What exactly triggers the first charge

**Not scale.** At one user — this project's current scale — 50,000 MRUs is
unreachable, and the volume cliff is irrelevant. **The first charge is triggered by a
feature.** Candidates, in rough order of likelihood for this project:

| Trigger | Cost |
|---|---|
| Removing "Secured by Clerk" branding | Pro, **$25/mo** ($20/mo annual) |
| Any MFA, or passkeys | Pro, **$25/mo** |
| Custom email templates — and possibly Resend-as-sender; see item 4 caveat 2 | Pro, **$25/mo** |
| Session longer or shorter than the fixed 7 days | Pro, **$25/mo** |
| User bans or a blocklist | Pro, **$25/mo** |
| Application logs beyond 1 day | Pro (7-day retention), **$25/mo** |
| A satellite domain — **not needed, see item 1** | Pro **plus $10/mo per satellite** |
| 50,001st MRU | **$0.02/mo per MRU**, 50,001–100,000, decreasing above |

Features that bill **per feature rather than per user**, as the ticket asks to be
flagged (Pricing, read 2026-11-08):

- **B2B Authentication Enhanced: $100/mo** ($85 annual)
- **Administration Enhanced** (unlimited impersonation): **$100/mo** ($85 annual)
- **Protect:** 10,000 protection checks/month free, then **$0.002 per check** — the
  page's own example is 50,000 checks at $80/mo
- **Satellite domains: $10/mo each**
- **Additional SSO connections: $75/mo each** (Pro includes one)
- **Additional Directory Sync connections: $75/mo each, billing from 2027-01-01**
  (Pro includes one)
- **Additional Business dashboard seats: $20/mo each** (Business includes 10)
- SMS, where used: **$0.01 per SMS** in US/Canada

**The honest reading for a $0-at-current-scale constraint.** Clerk's free tier is
enormous on volume and will not be outgrown by this project. The cliff is the
**"Secured by Clerk" branding**, which Hobby keeps, plus the fixed 7-day session and
the absence of MFA. If the branding on the sign-in surface is acceptable, Clerk is
$0 indefinitely. If it is not, Clerk is $25/mo from day one — and that is a
cost-of-falling-off figure rather than a usage risk, which makes it predictable in a
way a per-MAU meter is not.

**Pricing-page conflict check:** I found no second Clerk page quoting a different free
allowance. The pricing page's own page title renders as "Pricing — Free Up to 50K
Users", consistent with its 50,000-MRU body text. An older 10,000-MAU figure
circulates in secondary write-ups; no current Clerk page I read asserts it, so it is
not recorded as a conflict.

---

## Item 6 — The exit path

### Self-hosting: none documented

I found **no Clerk documentation page for self-hosting or on-premise deployment**.
The production guide describes a hosted service reached by CNAME or proxy; the Account
Portal pages are "hosted on Clerk servers"
([Account Portal overview](https://clerk.com/docs/guides/account-portal/overview),
read 2026-11-08). A "Self-hosted UI" heading in a migration guide refers to building
your own sign-in interface with Clerk's components or API, not to running Clerk's
backend. The only explicit "no self-host option" statement I could find is in a
`clerk.com/articles/*` marketing explainer, which this file excludes as a source.

**Recorded as: not documented, rather than confirmed impossible.** Absence of a page
is weaker evidence than a statement. What would settle it: a direct statement from
Clerk, or an enterprise/data-residency page if one exists. For the purposes of the
decision this is a distinction without a difference — an undocumented self-host path
is not a path — but it should not be written up as a quoted fact.

### User export, including password hashes

**Favourable and self-serve.** Admins (or users in their personal workspace) can
export a CSV of users from the dashboard — **Settings → User exports → Export users**,
then download from the export history — and the CSV "includes their hashed passwords"
([Migrating your data — overview](https://clerk.com/docs/guides/development/migrating/overview),
read 2026-11-08). The same page gives a programmatic route: the `GetUserList` Backend
API endpoint or `getUserList()`. Self-serve export from the dashboard was shipped as a
dated feature ([Export your users directly from the Dashboard](https://clerk.com/changelog/2024-10-23-export-users),
dated 2024-10-23, read 2026-11-08).

Crucially, **full data exports are listed as included on the Hobby plan** (Pricing,
read 2026-11-08) — the export is not a feature we would have to pay to escape with.
Enterprise adds migration *assistance*, not the export itself.

**What the docs do not say:** the CSV's columns, and the hash format. The migration
overview "says the file is a CSV but doesn't list its columns or describe the hashing
format." A bcrypt format with `password_digest` / `password_hasher` columns is
asserted only by a `clerk.com/articles/*` page, which this file excludes. **Not
settled by documentation.** What would settle it: running one export on a free
instance and reading the header row. This matters concretely — whether we could
import those hashes into self-hosted Better Auth without forcing a password reset
depends entirely on the algorithm, and it is the single cheapest unknown to retire.
The docs also do not enumerate what is excluded from the export (sessions, OAuth
connections).

### What migrating away actually costs

- **Users and passwords: cheap**, assuming the hash format is importable — a CSV
  download, no vendor negotiation, no paid tier.
- **Social/OAuth connections: not portable** in principle, since they are tied to the
  provider. Out of scope here anyway — social sign-in is not a criterion.
- **Our own code: the real cost.** Whatever ticket 26 builds to replace the FK cascade
  is Clerk-shaped: the `emails.created`/`email.created` webhook handler, the Svix
  signature verification, the `authorizedParties` wiring, the `DELETE /v1/users`
  call. That is the rework ADR 0003 caused once already when it superseded tickets
  01–03, and it is the cost that should weigh in ticket 27, not the CSV.
- Migration typically signs users out once. Immaterial at one user.

---

## Item 7 — GCP interaction

**No documented coupling to a GCP billing account or any GCP quota.** Clerk is a
hosted SaaS reached over HTTPS; nothing in it is provisioned through GCP, so the
per-billing-account allowance problem that ADR 0003 rejected in Supabase and ADR 0004
accepted narrowly for Secret Manager does not recur. Ticket 18's open question is
untouched by this candidate.

What it does touch on the Cloud Run deployment:

- **One secret.** `CLERK_SECRET_KEY` belongs in Secret Manager, mounted by Cloud Run.
  Clerk's production guide says to swap development keys for production keys stored as
  environment variables and lists GCP among the hosts that make these easy to add
  (Deploy to production, read 2026-11-08). Per ADR 0004 this consumes one of the **6
  free active secret versions per billing account**, and superseded versions must be
  **destroyed, not merely disabled**, to stay free. A publishable key is public and
  needs no secret.
- **A public webhook route.** Both the `user.deleted` backstop and the
  `emails.created` Resend hand-off require a publicly reachable, unauthenticated-at-
  the-edge endpoint on the Cloud Run service, verified by Svix signature inside the
  handler. Two consequences for ADR 0004's shape: the service cannot require Cloud
  Run IAM invoker auth on that path, and **Clerk's webhook delivery lands on a
  scale-to-zero service**, so the first attempt may hit a cold start. Clerk's
  at-least-once retries plus dashboard replay cover this, but it is a real
  interaction. Clerk documents the option of restricting requests to Svix's webhook
  IP ranges, which Cloud Run cannot enforce at the edge without a load balancer and
  Cloud Armor — so that restriction, if wanted, is in-handler only.
- **Outbound HTTPS from Cloud Run** to `api.clerk.com` for `authenticateRequest()`
  JWKS fetches and for the delete call. Neon is already reached over the public
  internet (ADR 0004), so no VPC work is introduced. Supplying `jwtKey` makes
  verification networkless, which removes the JWKS fetch from the request path
  entirely — worth doing given ADR 0004's note that cold starts already sit in the
  request path twice.
- **`authorizedParties` must list the client's real production origin**, which is the
  one place where the still-open domain-layout decision (ticket 15) and the client's
  ticket 13 feed into Clerk configuration.
- **No Cloud Run-specific guide exists.** Clerk has no documented Cloud Run or GCP
  deployment page; the only Cloud Run material on the domain is a
  `clerk.com/articles/*` Python walkthrough, excluded as a source. Nothing suggests an
  obstacle — the requirements are "serve HTTPS, hold a secret, expose a route" — but
  there is no vendor-blessed recipe.
- **Unrelated to our deployment:** Clerk's own Google *social* connection requires
  credentials from the Google Cloud Console in production. Out of scope — social
  sign-in is not a criterion — but worth noting that it is the only place Clerk's docs
  touch GCP, and it is not this coupling.

---

## Where Clerk's own pages conflict, or fall silent

Recorded with dates rather than resolved, per the ticket's instruction.

**Conflicts (two Clerk pages disagreeing):**

1. **Webhook event name for outbound mail.** `emails.created` on the Email and SMS
   templates page vs `email.created` on the webhooks overview and the 2026-10-26
   changelog. Both read 2026-11-08. Settled by the dashboard's Event Catalog.

**Silences (decision-relevant, not settled by documentation):**

2. **Is "Delivered by Clerk" toggleable on the free plan?** The templates page is
   silent on plans; the pricing page gates "custom email templates" to Pro. This
   decides whether Resend-as-sender costs $0 or $25/mo. **Highest-value unknown in
   this file.** Settled by opening the page on a Hobby instance.
3. **An explicit statement that the API may be on an unrelated registrable domain.**
   The mechanism covers it and the worked examples use a subdomain. Settled by a
   10-minute development-instance test.
4. **Whether an ordinary HTTPS SPA needs an `allowed_origins` entry.** Documented only
   for browser-like non-HTTP origins. Settled by a development instance.
5. **Normative signing algorithm.** RS256 appears in examples on two pages, never in
   prose. Settled by fetching `/.well-known/jwks.json` and reading `alg`.
6. **The export CSV's columns and hash format.** Settled by one export.
7. **`@clerk/backend`'s Node version, module format and types.** Clerk's docs do not
   state them. Settled by the package's `package.json` on npm — the primary source,
   outside this file's clerk.com-only scope.
8. **The webhook retry schedule.** Clerk defers to Svix. Settled by Svix's docs, which
   are a different vendor's primary source.
9. **The full event catalogue** lives in the dashboard, not the docs.
10. **Self-hosting** is absent from the docs rather than denied in them.

---

## Sources

All read 2026-11-08. Clerk docs pages carry no visible "Last updated" line; changelog
entries carry their own dates, given inline.

Topology and tokens:
- https://clerk.com/docs/request-authentication/overview
- https://clerk.com/docs/guides/development/making-requests
- https://clerk.com/docs/guides/how-clerk-works/overview
- https://clerk.com/docs/guides/how-clerk-works/tokens-and-signatures
- https://clerk.com/docs/guides/sessions/manual-jwt-verification
- https://clerk.com/docs/guides/sessions/jwt-templates
- https://clerk.com/docs/reference/backend/verify-token
- https://clerk.com/docs/guides/dashboard/dns-domains/satellite-domains
- https://clerk.com/docs/guides/development/deployment/production
- https://clerk.com/docs/guides/development/deployment/chrome-extension
- https://clerk.com/docs/reference/backend/types/backend-instance
- https://clerk.com/docs/guides/development/troubleshooting/using-production-keys-in-development

Users, webhooks, deletion:
- https://clerk.com/docs/guides/development/webhooks/overview
- https://clerk.com/docs/reference/backend/user/delete-user
- https://clerk.com/docs/reference/backend-api/tag/Users
- https://clerk.com/docs/guides/users/managing
- https://clerk.com/docs/reference/backend/overview

SDKs:
- https://clerk.com/docs/reference/overview
- https://clerk.com/docs/guides/development/sdk-development/overview
- https://clerk.com/docs/reference/javascript/overview
- https://clerk.com/docs/js-frontend/getting-started/quickstart
- https://github.com/wobsoriano/svelte-clerk *(community, Clerk-disclaimed)*
- https://svelte-clerk.netlify.app/kit/quickstart *(community, Clerk-disclaimed)*

Email:
- https://clerk.com/docs/guides/customizing-clerk/email-sms-templates
- https://clerk.com/docs/guides/development/troubleshooting/email-deliverability
- https://clerk.com/changelog/2026-10-26-test-email-addresses-no-longer-receive-email *(dated 2026-10-26)*

Pricing and exit:
- https://clerk.com/pricing
- https://clerk.com/docs/guides/development/migrating/overview
- https://clerk.com/changelog/2024-10-23-export-users *(dated 2024-10-23)*
- https://clerk.com/docs/guides/account-portal/overview
