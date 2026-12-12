# Auth0 as the identity provider

Research findings for `$FM_VAULT/Server Issues/server-half/issues/23-research-auth0.md`,
one of six candidate studies behind the identity-provider decision (ticket 27).
Facts and citations only. **This file decides nothing and provisions nothing.** No Auth0
tenant was created; every item marked **unverified by measurement** says what observation
would settle it.

- **Researched:** 2026-11-08. Every page below was read on that date.
- **Sources:** `auth0.com` (docs, pricing, Management API reference) and
  `auth0.github.io` (the SPA SDK's generated API reference, which is first-party and
  published from the SDK source). Where a figure comes from an Auth0 *blog* post rather
  than the docs, it is labelled as such and treated as weaker.
- **Pricing caveat:** Auth0's pricing page carries **no "last updated" date and no
  copyright year**. Every price and allowance below is "as served on 2026-11-08" and
  nothing on the page itself corroborates that. Auth0 has repriced repeatedly; these
  figures should be re-read, not remembered.
- **A note on one source:** the Svelte quickstart page embeds instructions addressed to
  AI models about how code must be generated. Those were treated as page data, not as
  instructions, and only the page's factual content is reported here.

---

## 5. Free tier and the cliff (taken first, per the ticket)

### The allowance

The Free plan is **$0/month** for both the B2C and B2B shapes and covers **up to 25,000
monthly active users**. Verbatim line items in the Free column:

- "Up to 25,000 monthly active users"
- "1 Custom Domain\*"
- "Secure Agentic AI workflows"
- "Passwordless Authentication"
- "Unlimited Social Connections\*\*"
- "5 Organizations"
- "Brand Customization"
- "Basic Attack Protection"
- "Community Support"
- "1 Enterprise Connection (NEW)"
- "Self-Service SSO (NEW)"
- "SCIM (NEW)"

Footnotes: "\* credit card verification required for custom domains" and
"\*\* subject to system limitations". The page also says "No credit card needed to sign
up."
Source: [Auth0 pricing](https://auth0.com/pricing) (read 2026-11-08, page carries no date).

**25,000 MAU is not a threshold this project can cross accidentally.** It is three orders
of magnitude above single-user scale. On the headline number, Auth0 is the most generous
free tier in this candidate set by a wide margin.

### What triggers the first charge

**Nothing in normal operation at this project's scale.** The free allowance is not
metered-with-overage in anything the pricing page states: it lists "Up to 25,000 monthly
active users" and **says nothing about what happens on exceeding it**. There is no
documented overage rate and no documented auto-upgrade.
**Unsettled from documentation.** What would settle it: the Auth0 subscription agreement
or a sales answer. It does not matter at this project's scale and should not be chased.

The charges that *can* arrive are **feature-gated, not volume-gated** — and two of them
land on things this project needs:

| Gate | Where it bites | Source |
| --- | --- | --- |
| **Bulk user export** — "The feature is not available on the Free plan." | Item 6, the exit path | [Bulk user exports](https://auth0.com/docs/manage-users/user-migration/bulk-user-exports) |
| **Password hash / MFA secret export** — "This operation is not available for our Free subscription tier." | Item 6, the exit path | [Export data](https://auth0.com/docs/troubleshoot/customer-support/manage-subscriptions/export-data) |
| **Self-managed certificates on a custom domain** — "You must be an Auth0 Enterprise subscriber to use this option." | Not needed; Auth0-managed certs are the default | [Custom domains](https://auth0.com/docs/customize/custom-domains) |
| **Management API 2 requests/second** (burst 2, sustained 2/second) | Item 2, if a backfill or bulk reconcile is ever needed | [Free public cloud rate limits](https://auth0.com/docs/troubleshoot/customer-support/operational-policies/rate-limit-policy/rate-limit-configurations/free-public) |

The custom domain is **included on Free** — see item 1 — but it requires
**a credit card on file for verification**, which the page says "will not be charged".
So the shape of the cliff here is: *$0 stays $0, but using the custom domain means
handing Auth0 a card, and getting your users back out in bulk means paying.*

### The first paid tier

- **Essentials, B2C: $35/month** ($385/year) at the lowest step, which is **500 MAUs**.
- **Essentials, B2B: $150/month** ($1,650/year) at 500 MAUs.
- B2C MAU steps offered: 500, 1,000, 2,500, 5,000, 7,500, 10,000, 20,000, 30,000, 40,000,
  50,000.
- Next tier up, Professional: **$240/month** B2C / **$800/month** B2B at 500 MAUs.
- Enterprise: custom pricing; the Private Deployment add-on sits here.

Source: [Auth0 pricing](https://auth0.com/pricing) (read 2026-11-08).

**The pricing structure has a discontinuity worth naming.** Free covers 25,000 MAU;
Essentials *starts* at 500 MAU for $35/month. The paid tiers are not a continuation of the
free allowance — they are a different product, bought for features. A community report
(not docs, not relied on here) says the Essentials MAU count is not added to the free
quota on upgrade. The practical reading: **you do not leave Free because you grew; you
leave Free because you needed a gated feature.** For this project the only such feature
in sight is bulk export, and that is an exit-day cost, not a running cost.

---

## 1. Separate frontend and backend domains — the decisive item

**Yes. Documented, supported, and not a roadmap item.** Auth0's model does not couple the
API to the SPA's domain at all: an API is registered as its own resource server with its
own **API Identifier**, and the SPA asks for a token for that identifier via the
`audience` parameter. The identifier is an opaque string, not a domain, so "different
registrable domain" is not a case Auth0 has to support specially — it is the default
shape.

### The mechanism

| Element | What the docs say | Source |
| --- | --- | --- |
| Flow | **Authorization Code Flow with PKCE**, for public clients; SPAs named explicitly. SDK generates `code_verifier`, derives `code_challenge`, sends the challenge to `/authorize` and the verifier to `/oauth/token`. | [Authorization Code Flow with PKCE](https://auth0.com/docs/get-started/authentication-and-authorization-flow/authorization-code-flow-with-pkce) |
| Token format | Access tokens for a **custom API** follow the JWT standard and are "self-contained therefore it is not necessary for the recipient to call a server to validate the token." Tokens whose only audience is `/userinfo` are opaque. | [Access tokens](https://auth0.com/docs/secure/tokens/access-tokens) |
| Algorithm | The docs say the receiving API "should use the RS256 signing algorithm." Auth0's own default algorithm is **not stated** on the access-token pages; the profile page gives `RS256` only as an example value of `alg`. | [Access tokens](https://auth0.com/docs/secure/tokens/access-tokens), [Access token profiles](https://auth0.com/docs/secure/tokens/access-tokens/access-token-profiles) |
| Lifetime | "By default, an access token for a custom API is valid for 86400 seconds (24 hours)." | [Access tokens](https://auth0.com/docs/secure/tokens/access-tokens) |
| Refresh | **Refresh token rotation.** Each exchange returns a new refresh token and invalidates the used one; descendants form a "token family"; reuse of an invalidated token invalidates the whole family and forces re-authentication (logged as `ferrt`). Default absolute `token_lifetime` with rotation on is **30 days** (2,592,000s), configurable to 1 year, and "the lifetime does not extend when tokens are rotated." Reuse interval (`leeway` / "Rotation Overlap Period") is **disabled by default**. | [Refresh token rotation](https://auth0.com/docs/secure/tokens/refresh-tokens/refresh-token-rotation), [Configure refresh token rotation](https://auth0.com/docs/secure/tokens/refresh-tokens/configure-refresh-token-rotation) |
| Cookie requirement for **login** | **None.** Cross-origin cookie trouble is confined to *embedded* login: "Cross-origin authentication applies only when authenticating against a directory using a username and password" from a web app. Universal Login is a full-page redirect, so the SPA's domain is irrelevant to it. | [Cross-origin authentication](https://auth0.com/docs/authenticate/login/cross-origin-authentication) |
| CORS settings | **Allowed Origins (CORS)** is "List of URLs that are allowed to make Cross-Origin Resource Sharing (CORS) requests to Auth0." Separate from **Allowed Web Origins**, which governs cross-origin auth, Device Flow and `web_message`. | [Application settings](https://auth0.com/docs/get-started/applications/application-settings) |
| CORS on our own API | The Node backend quickstart configures the `cors` package with an explicit origin list, and gives a **production example restricting origins to a different domain than the API** (`https://myapp.com`, `https://www.myapp.com`). | [Node backend quickstart](https://auth0.com/docs/quickstart/backend/nodejs) |

### The custom-domain question, and a conflict between two Auth0 pages

This is the point the ticket flagged as most likely to turn item 1 into an item 5 problem.
**Two of Auth0's own pages pull in different directions, so both are recorded.**

**Page A — the SPA SDK's generated API reference**, documenting `useRefreshTokens` on
`Auth0ClientOptions`, read 2026-11-08:

> "Standard technique relies on cookies. Because browsers increasingly block third-party
> cookies, it requires a Custom Domain" — and the option's documentation presents
> **a Custom Domain with `useRefreshTokens: false` as the recommended approach**, with
> refresh tokens framed as the fallback for when third-party cookies are blocked.

Source: [`Auth0ClientOptions`](https://auth0.github.io/auth0-spa-js/interfaces/Auth0ClientOptions.html).

**Page B — the SPA SDK guide page**, read 2026-11-08, has it the other way round:

> The SDK "can be configured to use rotating Refresh Tokens to get new access tokens
> silently. These can be used to **bypass browser privacy technology that prevents access
> to the Auth0 session cookie** when authenticating silently, as well as providing
> built-in reuse detection." Configure it with `useRefreshTokens: true`.
> And: getting an access token silently *without* refresh tokens "will not work in
> browsers that block third-party cookies, such as Safari and Brave."

Source: [Auth0 Single Page App SDK](https://auth0.com/docs/libraries/auth0-single-page-app-sdk).

**They are reconcilable as two routes to the same end, but they disagree on which is
recommended.** Route A: custom domain, cookies are first-party, silent auth via hidden
iframe works. Route B: refresh-token rotation, no reliance on the Auth0 session cookie at
all. The pages agree on the one thing that matters: **doing neither breaks in Safari and
Brave.**

**The answer to the ticket's specific worry: no, a paid custom domain is not required.**
Two independent reasons:

1. **The custom domain is on the Free plan anyway.** One custom domain is a Free line item;
   the gate is credit-card verification, not payment, and the card "will not be charged".
   Only *self-managed certificates* need Enterprise. So even taking Route A, item 1 does
   not cascade into a bill. It cascades into putting a card on file.
   Sources: [pricing](https://auth0.com/pricing), [custom domains](https://auth0.com/docs/customize/custom-domains).
2. **Route B avoids the custom domain entirely**, and is what Auth0's own Svelte quickstart
   does — see item 3.

### The catch in Route B, which is real and is about storage, not domains

SDK v2 defaults, from the generated API reference:

- `useRefreshTokens` — "The default setting is `false`."
- `useRefreshTokensFallback` — "If true, fallback to the technique of using a hidden
  iframe and the `authorization_code` grant with `prompt=none`. If false, the iframe
  fallback is not used." **"The default setting is `false`."**
- `cacheLocation` — "Valid values are `memory` or `localstorage`. The default setting is
  `memory`."

So on defaults there is no refresh at all. Turning `useRefreshTokens` on with the default
`memory` cache means, in the guide page's words, "refresh tokens will be lost when
refreshing the page" — the session dies on every reload. Making it survive a reload needs
`cacheLocation: 'localstorage'`, and Auth0's own token-storage page is blunt about the
cost: if an attacker runs JavaScript in the SPA via XSS, "they can retrieve the tokens
stored in local storage." That page recommends in-memory storage as "the most secure
option" and names local storage as "a viable alternative" specifically "when these are not
possible due to browser restrictions (for example, ITP2)."
Source: [Token storage](https://auth0.com/docs/secure/security-guidance/data-security/token-storage).

**So the honest statement of item 1 is:** separate domains are fully supported and free,
and the trade is not money but token storage — a refresh token in `localStorage` (XSS
exposure, Auth0-documented) versus a custom domain plus iframe silent auth (a card on
file, and dependence on third-party-cookie behaviour Auth0 itself calls increasingly
blocked). **Unverified by measurement:** that `getTokenSilently` with rotation succeeds
from a different registrable domain with third-party cookies fully blocked. What would
settle it: a tenant, the two deployed origins, and Safari with cross-site tracking
prevention on.

---

## 2. What it does to the foreign-key cascade

### Where the user record lives

**Outside Postgres.** Users live in an Auth0 tenant (a Auth0-hosted database connection).
ADR 0001 and ADR 0002 make the local user row a foreign-key target with
`on delete cascade`, so a local row must be created and destroyed in step with Auth0.
Auth0 provides no Postgres-side anything; everything below is application work.

### Creation — JIT provisioning is the sound path

Two documented options:

- **`post-user-registration` Action.** "Triggers asynchronously after a user is created",
  for signups on a **database or passwordless connection** (social connections are not
  mentioned). It is listed as an **asynchronous, non-blocking** trigger. **The page says
  nothing about failure handling, retries, or delivery guarantees.** An async non-blocking
  hook with no documented retry is not a safe sole mechanism for creating a
  foreign-key target.
  Source: [Post-user-registration flow](https://auth0.com/docs/customize/actions/flows-and-triggers/signup-and-login-flows/post-user-registration-flow).
- **JIT provisioning in our own API** — upsert the local row on first authenticated
  request, keyed on the `sub` claim. Needs no Auth0 feature at all, is synchronous with
  the thing that needs the row to exist, and is idempotent. Auth0 does not document this
  as a named feature because it is entirely on our side.

The full Actions trigger inventory is **5 flows, 8 triggers**: `pre-user-registration`,
`post-user-registration`, `post-login`, `send-phone-message`, `post-change-password`,
`password-reset-post-challenge`, `credentials-exchange`, `custom-token-exchange`.
Source: [Actions flows and triggers](https://auth0.com/docs/customize/actions/flows-and-triggers).

### Deletion — there is no `user.deleted` webhook, and this is the clearest finding

**There is no Action trigger for user deletion.** No `post-user-deletion` or equivalent
exists in the inventory above. Auth0 has no general-purpose entity webhook system at all.

What exists instead is **Log Streams**, which can carry a deletion *log event*:

- `sdu` — "User successfully deleted", in the **User/Behavioral - Success** filter.
- `fdu` — "Failed user deletion", in **User/Behavioral - Failure**.
  Source: [Log stream event filters](https://auth0.com/docs/customize/log-streams/event-filters).

Delivery properties of a custom webhook log stream, which are **adequate but not
transactional**:

- **"We guarantee logs are delivered at least once."**
- Retries: "We attempt to deliver the log to your server up to three times." No backoff or
  delay is documented. "We restart this process for any errored log until the problem is
  resolved."
- Auto-pause: "If we fail to reach your server for 7 consecutive days, we'll automatically
  pause the stream." Resuming is **manual**.
- Replay: while paused, "log events are not discarded. They are queued and will be
  delivered once the log stream is resumed", and "if the stream is resumed within the
  retention window, all logs generated during the pause are delivered." The retention
  window is the tenant's log retention period, **which these pages do not state for the
  Free plan**.
- **Signature verification: none.** The only authentication is an optional Authorization
  Token, "The value in the Authorization header of the request" — **a static shared
  secret, not an HMAC signature.** Replay protection and payload integrity are therefore
  on us.
- A "Starting Cursor" sets a "Specific day and time to start the stream from"; the docs
  do **not** present it as a replay mechanism for missed events.
- Ordering, timeouts and response-time expectations: **not documented.**
- Format: JSON Lines (or arrays/objects); self-signed certificates not supported.

Sources: [Custom log streams](https://auth0.com/docs/customize/log-streams/custom-log-streams),
[Check log stream health](https://auth0.com/docs/customize/log-streams/check-log-stream-health).

**Unsettled from documentation:** whether `sdu` fires for *every* deletion path (Dashboard,
Management API, and any Auth0-initiated removal) and what its payload contains. What would
settle it: a tenant with a log stream pointed at a request bin, deleting a user by each
route and reading the payloads.

### Can deletion originate in our own API?

**Yes, and it should.** `DELETE /api/v2/users/{id}` is a documented Management API
endpoint: scope `delete:users` (or `delete:current_user`), returns **204 "User successfully
deleted"**, and "This action cannot be undone." The page does not say anything about what
else is removed or notified.
Source: [Delete a user by ID](https://auth0.com/docs/api/management/v2/users/delete-users-by-id).

**The recommended shape for this project**, given the above: our API owns the delete. It
deletes the local row (cascading per ADR 0001/0002) and calls `DELETE /api/v2/users/{id}`,
in whichever order the failure semantics prefer. The Log Stream `sdu` event becomes a
*reconciliation* signal for deletions that bypassed our API — an out-of-band Dashboard
delete — not the primary mechanism. That inverts the dependency: we are not waiting on a
webhook whose guarantees are "at least once, no signature, three tries, manual resume".

The one constraint to size: the **Management API on Free is 2 requests/second (burst 2,
sustained 2/second)**. Fine for interactive deletes; it makes any bulk reconcile slow.
Source: [Free public cloud rate limits](https://auth0.com/docs/troubleshoot/customer-support/operational-policies/rate-limit-policy/rate-limit-configurations/free-public).

---

## 3. Client SDK maturity

### Svelte 5 / SvelteKit — a first-party quickstart exists, and it is in Beta

**There is an official Auth0 Svelte quickstart, it targets Svelte 5, and it is marked
Beta.** This is better than the ticket anticipated.

- "works with **Svelte 5.x and newer**"
- Requires **Node.js 20 LTS or newer**
- Uses **`@auth0/auth0-spa-js`** — the SPA SDK directly, as the ticket predicted; there is
  no `auth0-svelte` package
- Scaffolds with `sv create` and Vite; the auth store imports `browser` from
  `$app/environment`, **a SvelteKit module** — so it is SvelteKit-shaped in practice,
  though "the page never calls it a SvelteKit app"
- Config shown: **`useRefreshTokens: true`** and **`cacheLocation: 'localstorage'`**
- Marked **Beta**; the page does not label itself first-party, but it is hosted in Auth0's
  documentation
- **It does not show the audience-scoped case.** `authorizationParams` sets only
  `redirect_uri`; there is no `audience`, and no call to a separate API is shown. A
  `getToken()` helper wraps `getTokenSilently()`.

Source: [Add login to your Svelte application](https://auth0.com/docs/quickstart/spa/svelte).

**Note what that config choice says.** Auth0's own Svelte quickstart picks
`localstorage` + refresh tokens — Route B above, no custom domain — which is the
*opposite* of the recommendation in the SDK's own API reference. A third data point in the
same conflict, and the one closest to this project's stack.

**The gap to close is small but real:** the quickstart stops short of the audience-scoped
access token, which is precisely the part this project needs. The missing step is adding
`audience: <API identifier>` to `authorizationParams`, which is documented on the
architecture-scenario pages. **Unverified by measurement.**

No first-party SvelteKit SDK exists. Community packages found (`arnemolland/sveltekit-auth0`,
`rmunn/sveltekit-auth0-unofficial`, `dopry/svelte-auth0`) are **not endorsed by Auth0, not
assessed here, and at least one is a wrapper around `auth0/nextjs-auth0` using older
SvelteKit APIs**. They should not be counted as support.

### Server side — and a Node 26 problem

The Node backend quickstart recommends **`express-oauth2-jwt-bearer`**, with a Beta
quickstart using `@auth0/auth0-express-api` that "will soon replace this guide." It
validates `iss` and `aud`; `issuerBaseURL` is `https://` + tenant domain, `audience` is the
API identifier; `iss` must carry a **trailing slash**; and it insists on an access token
obtained with the API's audience rather than an ID token.

Two frictions for this repo:

- **Node version: the quickstart's supported range is `^18.12.0 || ^20.2.0 || ^22.1.0 ||
  ^24.0.0`. Node 26 is not in it.** This is the quickstart's stated range, not necessarily
  the library's `engines` field. **Unverified by measurement.** What would settle it:
  reading the installed package's `engines` and running it on Node 26.
- **It is CommonJS.** Examples use `require()` and the supplied `tsconfig.json` sets
  `"module": "commonjs"`. TypeScript is catered for; **ESM is not demonstrated.**

Source: [Node backend quickstart](https://auth0.com/docs/quickstart/backend/nodejs).

The Express coupling is avoidable — an audience-scoped Auth0 access token is an ordinary
RS256 JWT with a JWKS endpoint, verifiable with any JOSE library — but then none of
Auth0's server-side documentation applies to our code.

---

## 4. Email sign-in and the sender

**The strongest item in this study. Resend is a first-party documented integration, and
Auth0 can send verification *links*.**

### Resend as the sender

Auth0 has **a dedicated docs page for Resend**, and `resend` is a named value in the
Management API's email-provider endpoint. The supported external provider list is: Amazon
SES, Azure Communication Services, Mandrill, Microsoft 365 Exchange Online, **Resend**,
SendGrid, SparkPost, Mailgun — plus generic SMTP by "adding SMTP server details directly",
plus a custom Action for anything unsupported.

Setup: create a Resend API key; in **Dashboard > Branding > Email Provider** enable "Use my
own email provider", pick Resend, enter the From address and API key. "The From email
address must use a domain you have verified with Resend." If passwordless email is used,
that connection's From address must match. Prerequisite: "You must configure your provider
to allow inbound connections from specific Auth0 IP addresses" — that allowlist is on
Resend's side. A **Send Test Email** button exists.

**No plan requirement is stated on either page.**

Sources: [SMTP email providers](https://auth0.com/docs/customize/email/smtp-email-providers),
[Configure Resend as an email provider](https://auth0.com/docs/customize/email/smtp-email-providers/resend).

### Verification links — the thing Neon's shared sender could not do

Auth0 ships **11 email templates**, including both of the ones that matter:

"Blocked account email", "Change password code email", "Change password link email",
"MFA enrollment email", "MFA verification code email", "Password breach alert email",
"Passwordless OTP email", "User invitation email", **"Verification code email"**,
**"Verification link email"**, "Welcome email".

So email verification by **link** and by **code** are both first-class. The one gate:
"Email template customization is not available when using the built-in email provider", and
"After you configure an external SMTP email provider, you can modify email templates to
customize your emails." Configuring Resend is therefore a prerequisite for template
control — which this project wants anyway.
Source: [Email templates](https://auth0.com/docs/customize/email/email-templates).

### Email-and-password, and email OTP

Both documented. Email-and-password is the standard Auth0 database connection.
**Email OTP** is a documented passwordless method: a one-time password sent by email, with
configurable **OTP Length**, valid "(by default) for three minutes before it expires", and
**no plan requirement stated**.
Source: [Email OTP](https://auth0.com/docs/authenticate/passwordless/authentication-methods/email-otp).

Relevant Free-plan rate limits: `/passwordless/start` is 50/hour per IP;
`/dbconnections/change_password` is 1/minute per IP-to-email.
Source: [Free public cloud rate limits](https://auth0.com/docs/troubleshoot/customer-support/operational-policies/rate-limit-policy/rate-limit-configurations/free-public).

---

## 6. The exit path — the weakest item, and it is weak on the Free tier specifically

### Self-hosting: none

The deployment options are **Public Cloud** (multi-tenant, Auth0's own cloud), **Private
Cloud on AWS**, and **Private Cloud on Azure**. All three are **Auth0-managed services**;
the private options are described as "a dedicated, managed cloud service", and the page
lists **no option a customer runs themselves**. Private Deployment is an **Enterprise
add-on**.
Sources: [Deployment options](https://auth0.com/docs/deploy-monitor/deployment-options),
[Private cloud deployments](https://auth0.com/docs/deploy-monitor/deploy-private-cloud).

A source conflict worth recording: the Private Cloud overview table lists only Azure,
while the Deployment Options page lists both AWS and Azure (both read 2026-11-08).
Immaterial here — neither is reachable from this project's budget.

**So there is no self-hosted Auth0 at any price.** That is a categorical difference from a
self-hostable candidate, independent of cost.

### User export: gated behind payment

- **Bulk export** via Dashboard (**User Management > Users > Import/Export Users**) or
  `POST /jobs/users-exports`. NDJSON or CSV; CSV capped at 30 fields and cannot take
  `app_metadata`/`user_metadata` as whole objects. Download link valid **60 seconds**,
  re-callable **within 24 hours**, job data deleted after 24 hours.
  **"The feature is not available on the Free plan."**
  Source: [Bulk user exports](https://auth0.com/docs/manage-users/user-migration/bulk-user-exports).
- The Management API's user-read endpoints remain available on Free, so users can be paged
  out by script at 2 requests/second. **Unverified by measurement**, and subject to Auth0's
  documented search/pagination caps. This is the free-tier escape hatch, and it is a hatch,
  not a door.

### Password hashes: gated behind payment *and* an executive signature

This is the single most onerous finding in the study. Password hashes and private keys are
**the only tenant data not available through the Management API**; Auth0 states "All data
in your Auth0 tenant is always under your control" and then excepts exactly these.

The documented process:

1. Generate a PGP key pair — "The key must include at least one RSA 4096-bit encryption
   subkey", 4096 bits or greater, "ECC and EDDSA keys are not supported", public key
   ≤35,000 ASCII-armored characters. The key's email must match the tenant admin account
   exactly, and that same admin must file the request.
2. Open a support case naming the tenant with the public key.
3. **Auth0 reviews eligibility — "not all requests qualify"**, with no ETA.
4. If approved: written authorization, confirmation from a **second tenant admin** (waived
   if sole admin), and a signed "Hashed Password and MFA Secret Export Acknowledgment"
   form requiring **a CISO, CSO or VP-level signature** — "Typed names are rejected."
5. Auth0 PGP-encrypts the export; a secure download link arrives by email, **expires after
   3 days**, and is tied to the case creator, who must still be a tenant admin.

And: **"This operation is not available for our Free subscription tier."** Auth0 also
"[is] unable to accept or guarantee requests for exports at a specific time and date."

**The hash algorithm and file format are not documented** on the page. **Unsettled.** What
would settle it: performing the export, which requires a paid plan and the signature chain
above.

Sources: [Export password hashes and MFA secrets](https://auth0.com/docs/manage-users/user-migration/export-password-hashes-and-mfa-secrets),
[Export data](https://auth0.com/docs/troubleshoot/customer-support/manage-subscriptions/export-data),
[Data export and transfer policy](https://auth0.com/docs/troubleshoot/customer-support/operational-policies/data-export-and-transfer-policy).

### What migrating away actually costs

Profiles and metadata: cheap, via bulk export on a paid plan or the Management API on Free.
**Credentials: not cheap at any tier, and not available at all on Free.** The realistic
free-tier exit is therefore *a forced password reset for every user* — which at this
project's current scale (one user) is nothing, and at any real scale is a material event.

Two mitigations the docs point at, neither relied on here: a **custom database connection**
keeps credentials in our own Postgres from day one and makes the hash-export process moot
— but it is a **Professional**-tier feature ($240/month B2C), so it is not available on
the path this project would actually take. And Auth0 keeping the existing social IdP client
IDs and secrets means social users survive a migration without re-consent; social sign-in
is explicitly **out of scope** per the parent map, so this earns nothing.

---

## 7. GCP interaction

**None. This is a clean result and the simplest answer in the study.**

- Auth0 is wholly external to GCP. **Google Cloud Platform is not mentioned anywhere in
  Auth0's deployment options**; Public Cloud runs on Auth0's own infrastructure and Private
  Cloud on AWS or Azure.
  Source: [Deployment options](https://auth0.com/docs/deploy-monitor/deployment-options).
- **No GCP Marketplace listing was found, so no billing flows through the GCP billing
  account**, and none of the per-billing-account allowance coupling that ADR 0003 rejected
  and ticket 18 is still open on applies here. Billing is direct to Auth0/Okta, by card.
  **Unverified by measurement**, in the sense that absence of a Marketplace listing was
  inferred from Auth0's own pages not naming one rather than from an exhaustive Marketplace
  search. What would settle it: a GCP Marketplace search for Auth0/Okta. A *negative*
  result is the desirable one here, and the negative is what the Auth0 pages imply.
- Cloud Run side: the API makes **ordinary outbound HTTPS** to the tenant domain for JWKS
  and to the Management API. No VPC connector, no static egress IP, no service account
  binding, no Workload Identity Federation. The one allowlist in play — Auth0's sending IPs
  for Resend — sits on **Resend's** side, not GCP's.
  Source: [Configure Resend as an email provider](https://auth0.com/docs/customize/email/smtp-email-providers/resend).
- Custom-domain DNS is a registrar/DNS task, not a GCP one.

Auth0 adds no coupling to the GCP billing account. On item 7 it is strictly better than any
candidate billed through GCP Marketplace.

---

## Contradictions and open questions, collected

### Auth0 pages that conflict with each other (both recorded, per the ticket)

1. **Is the custom domain or refresh-token rotation the recommended answer to third-party
   cookie blocking?** The SDK's generated API reference
   ([`Auth0ClientOptions`](https://auth0.github.io/auth0-spa-js/interfaces/Auth0ClientOptions.html),
   read 2026-11-08) says the standard technique "requires a Custom Domain" and recommends a
   Custom Domain with `useRefreshTokens: false`. The
   [SPA SDK guide](https://auth0.com/docs/libraries/auth0-single-page-app-sdk) (read
   2026-11-08) presents rotating refresh tokens as the way to "bypass browser privacy
   technology". The [Svelte quickstart](https://auth0.com/docs/quickstart/spa/svelte) (read
   2026-11-08) implements the second with `localstorage`, i.e. it does not follow its own
   SDK's recommendation. **Not resolved here.** It does not change the decision, because
   both routes are available on the Free plan.
2. **Which clouds host Private Cloud?** The Private Cloud overview lists Azure only; the
   Deployment Options page lists AWS and Azure. Both read 2026-11-08. Immaterial.

### Not settleable from documentation

| Question | What would settle it |
| --- | --- |
| What happens on exceeding 25,000 Free MAU — overage rate, suspension, or forced upgrade | The subscription agreement, or Auth0 sales |
| Whether `getTokenSilently` with rotation works from a different registrable domain with third-party cookies fully blocked | A tenant, two deployed origins, Safari with cross-site tracking prevention on |
| Whether `sdu` fires on every deletion path, and its payload shape | A log stream pointed at a request bin; delete a user by each route |
| Log retention window on Free (bounds log-stream pause recovery) | The log-retention docs page — not located at the URL tried; or the tenant's own settings |
| `express-oauth2-jwt-bearer` on **Node 26** (quickstart range stops at `^24.0.0`) | The installed package's `engines` field, and a run on Node 26 |
| Password hash algorithm and export file format | Performing the export — paid plan plus the signature chain |
| Whether Auth0 has a GCP Marketplace listing (expected: no) | A GCP Marketplace search |
| MAU counting rules in detail (the docs do not define MAU; only an Auth0 **blog** post does) | Auth0's billing documentation or sales; immaterial at this scale |

### Where this contradicts nothing in the ADRs

Nothing here contradicts ADR 0001 or ADR 0002; the user row stays a foreign-key target and
Auth0 obliges us to own its lifecycle from our own API, which those ADRs can accommodate.
ADR 0003's choice of Neon Managed Better Auth is the thing under re-decision and is not
adjudicated here. **ADR 0003 and ADR 0004 do not exist in the repository as of this
branch** (`docs/adr/` holds 0001 and 0002 only); they are referenced by the ticket and the
map but were not available to read, so no claim in this file depends on their contents.
