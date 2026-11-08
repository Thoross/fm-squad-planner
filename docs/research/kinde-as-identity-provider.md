# Kinde as the identity provider

Research findings for `$FM_VAULT/Server Issues/server-half/issues/25-research-kinde.md`,
one of six candidate studies behind the identity provider decision (ticket 27).
Facts and citations only. This file decides nothing and provisions nothing.

- **Researched:** 2026-11-08. Every page below was read on that date. Kinde's docs
  pages carry no "last updated" line, so the read date is the only date available
  for them; the pricing page's only self-dating is its footer, `© 2026 Kinde
  Australia Pty Ltd`.
- **Sources:** `kinde.com/pricing`, `docs.kinde.com`, the npm registry metadata for
  the `@kinde-oss/*` and `@kinde/*` packages, and the
  `kinde-oss/kinde-sveltekit-sdk` GitHub repository (Kinde's own org). Primary
  sources only. Two facts rest on Kinde's community forum rather than its docs and
  are labelled as such.
- **Not verified by observation:** no Kinde business was created, no application
  registered, no token issued, no export run. Items marked **unverified by
  measurement** say what observation would settle them.
- **Pricing caveat:** the ticket warns that Kinde has repriced. The figures below
  were scraped from the live page on 2026-11-08 and are quoted verbatim. Any
  remembered figure — notably a 7,500 MAU free tier — is stale.

---

## 1. Separate frontend and backend domains — the decisive item

**Yes. Documented and supported, not a roadmap item, and the mechanism is a bearer
token rather than a shared cookie.** This is Kinde's strongest showing against the
rubric, and it is the item on which Neon's own pages contradicted each other.

[Authenticating single-page apps (SPAs)](https://docs.kinde.com/build/applications/authenticating-spa/)
sets out two options explicitly, and the first is this project's topology:

- **Option 1, client-side.** The SPA runs Authorization Code flow with PKCE —
  "Instead it uses the Authorization Code Flow with Proof Key for Code Exchange
  (PKCE) extension" — and then "send[s] the access token you received from Kinde to
  your API in the **Bearer header**". The page places no domain restriction on this
  flow. The access token is obtained with `getAccessToken()` and passed in an
  `Authorization` header.
- **Option 2, server-side API routes.** The API shares a session with the front end
  through a "`secure`, `same-site`, `httpOnly` cookie", and for this option the page
  states the constraint plainly: "both your API and front-end need to be hosted on
  the same domain."

So the cookie-sharing restriction that sank Neon's Managed Better Auth exists at
Kinde too — but it is scoped to *one of two* documented options, and the other
option is the bearer-token one. Nothing is marked coming soon.

### The mechanism, in detail

**Flow and endpoints.**
[Use Kinde without an SDK](https://docs.kinde.com/developer-tools/about/using-kinde-without-an-sdk/)
documents the raw OIDC surface, all relative to `<YOUR_DOMAIN>` (the Kinde
subdomain or a custom domain):

| Purpose | Path |
| --- | --- |
| Discovery | `/.well-known/openid-configuration` |
| Authorization | `/oauth2/auth` |
| Token | `/oauth2/token` |
| Userinfo | `/oauth2/v2/user_profile` |
| JWKS | `/.well-known/jwks` |
| Revocation | `/oauth2/revoke` |
| Introspection | `/oauth2/introspect` |
| Logout | `/logout` |

`response_type=code` is required and **the Implicit Flow is not supported**.
`code_challenge_method` is `S256`; `code_challenge` is required for public clients
"such as SPAs and mobile apps". `state` must be at least 8 characters. The token
exchange sends `code_verifier` in place of `client_secret`. Refresh requires the
`offline` scope and `grant_type=refresh_token`.

**Algorithm and validation.**
[Verifying JSON Web Tokens](https://docs.kinde.com/build/tokens/verifying-json-web-tokens/)
is unambiguous: RSA 2048 + SHA-256, i.e. **RS256**, and "Kinde does not support
HMAC signing". The page says "Verify that the token is signed with `RS256`
algorithm (see the `alg` header in the token response)." Public keys are published
at `https://<your_subdomain>.kinde.com/.well-known/jwks`, which standard JWKS-aware
libraries fetch and cache. The claims to check are `iss` (unique per environment),
`aud` (if an API is registered; Kinde supports multiple audiences as a JSON array)
and `exp`/`iat`. The page recommends no specific Node library and points to the
OpenID Foundation's list — so our API picks its own (`jose` or `jwks-rsa` +
`jsonwebtoken`). The SPA page warns that hand-rolling validation is risky: "it can
be easy to miss something and accidentally introduce serious security
vulnerabilities."

**Audiences and M2M.**
[Register and manage APIs](https://docs.kinde.com/developer-tools/your-apis/register-manage-apis/):
you add an API under *Settings > Environment > APIs* with a name and an audience
("a unique identifier for this API"), then authorize the application against it.
The ID and audience cannot be edited after saving. The SDK then passes an
`audience` parameter on the authorization request; Kinde checks that an API with
that audience is registered and enabled for the requesting client id, and if so
adds it to `aud` (e.g. `{"aud": ["api.example.com/v1"]}`). Registering an API and
setting audiences is **not plan-gated**; only importing scopes from an OpenAPI spec
is (Plus and above). The pricing table lists "Secure your API" as Included on Free.

**Token lifetimes.**
[Configure token and session expiry](https://docs.kinde.com/build/tokens/configure-tokens/),
all configurable per application under *Settings > Environment > Applications >
[app] > Tokens*:

| Token | Default |
| --- | --- |
| Access token | 24 hours (86,400s) |
| ID token | 1 hour (3,600s) |
| Refresh token | 15 days (1,296,000s) |
| SSO session | no default stated; set as an inactivity timeout |

Constraint: "The refresh token lifetime must always be set longer than the access
token lifetime." Kinde advises against extending access tokens beyond one day and
recommends a short session inactivity limit. Note the contrast with Neon's
15-minute Ed25519 bearer token: Kinde's default access token is **24 hours**, which
is a long window for a token a browser holds, and is worth shortening deliberately.
Only activity Kinde itself sees (authenticated requests to Kinde) resets the session
timer — local navigation in our SPA does not.

### Is a custom domain required, and at which tier?

**Not required for the bearer-token flow, and it is on the Free plan anyway.**
This is the cleanest answer in the whole study, and it is worth stating precisely
because the question has three different answers depending on what you are doing.

- **Tier.** The pricing page's comparison table lists **"Custom domain | Included |
  Included | Included | Included"** — i.e. Free as well as Pro, Plus and Scale. The
  Free plan's own feature bullet list says **"Use your own custom domain"**. There
  is no paid gate. (By contrast, *custom domain per org* is Plus and above.)
- **Not required in general.**
  [Use your own custom domain](https://docs.kinde.com/build/domains/pointing-your-domain/)
  presents it as optional, for trust, seamlessness and branding — it will "give your
  users the impression they have never left your application to authenticate". The
  Kinde subdomain remains a working production option; the page's own guidance on
  temporarily switching back to it treats the subdomain as a fallback.
- **Required for two specific things.** First, **client-specific refresh token
  cookies**: "This option is available only when a custom domain is configured."
  Without it, applications on the same domain "can end up sharing a single
  refresh_token cookie", and signing in to one can overwrite the other's. With one
  SPA this collision does not arise, so the feature is not needed — but it becomes
  relevant if an admin app is ever split out. Second, the **first-party cookie** that
  persists authentication state: the custom domain page says a custom domain lets
  Kinde "securely set a first-party cookie", which keeps auth state "across
  full-page refreshes and new tabs". Without a custom domain, Kinde's cookie is
  third-party to our SPA's origin and subject to browser third-party-cookie policy.
- **Required for production in practice.** Kinde's React SDK FAQ (surfaced in search
  of its own docs) says the local-storage token option "absolutely should not be used
  in production and we highly recommend you use a custom domain". That is the real
  answer: a custom domain is free, and is the recommended production configuration
  for an SPA even though no page calls it mandatory.

### One vendor-page conflict, recorded rather than resolved

On whether the Management API can be reached through a custom domain:

- [Use your own custom domain](https://docs.kinde.com/build/domains/pointing-your-domain/)
  (read 2026-11-08) says you **still need your Kinde domain** for Kinde Management
  API access and machine-to-machine applications.
- [Connect to Kinde's API](https://docs.kinde.com/developer-tools/kinde-api/connect-to-kinde-api/)
  (read 2026-11-08) says `<YOUR_DOMAIN>` is "either your Kinde subdomain" **or** your
  custom domain such as `https://auth.your_business.com`, while the `audience` value
  stays in the `https://<your_business>.kinde.com/api` form.

Both read on the same day. The reconciling reading is that the *audience* must be
the `.kinde.com/api` string while the *token endpoint host* may be either — but no
single page says that. **What would settle it:** issuing one M2M
`client_credentials` token against a custom domain host and seeing whether it is
accepted. Low stakes either way: the API can simply use the Kinde subdomain for
Management API calls.

### A known cross-origin bug, in Kinde's own words

The React SDK FAQ describes `invalid_grant` errors after silent refresh, "which
typically happens with a custom domain and httpOnly cookies": the rotated
`refresh_token` arrives in a `Set-Cookie` header that the browser will not process
unless the refresh request was made with `credentials: "include"`. Kinde calls this
a **known SDK issue** and offers a workaround (call `refreshToken()` explicitly,
check `SameSite` and `Path`). This is in a *React* SDK FAQ, not the vanilla JS one,
and no page covers a genuinely cross-*registrable*-domain SPA setup directly.
**Unverified by measurement:** whether the vanilla `@kinde-oss/kinde-auth-pkce-js`
SDK refreshes cleanly from an SPA on one registrable domain against a Kinde custom
domain on another. A ten-minute spike with a real Kinde business and two local
hosts files would settle it, and should be run before this candidate is chosen.

---

## 2. What it does to the foreign-key cascade

**The user record lives entirely outside Postgres, in Kinde.** There is no
self-host option and no database we own. ADRs 0001 and 0002 make the user row a
foreign-key target with `on delete cascade`, so a local mirror row is mandatory, and
keeping it in step is application code we write. Kinde documents the three
mechanisms needed to do that properly, and all three are usable on the Free plan —
with one sharp limit.

### Webhooks: the event exists, and so does a free-plan cap of one

[Add and manage webhooks](https://docs.kinde.com/integrate/webhooks/add-manage-webhooks/)
lists the full event catalogue. The relevant ones:

- **User management:** `user.updated`, **`user.deleted`**, plus `role.*`,
  `permission.*`, `organization.updated`, `organization.deleted`.
- **Authentication:** `user.created`, `user.authenticated`,
  `user.authentication_failed`, `organization.created`, `subscriber.created`,
  `access_request.created`.
- **Passkey:** `passkey.added`, `passkey.removed`. **Billing:** nine `customer.*`
  events.

`GET /api/v1/event_types` lists them programmatically, and `GET
/api/v1/events/{event_id}` retrieves a single event by id.

One caveat that matters for provisioning: "The `user.created` trigger does not fire
when you import users." A bulk import into Kinde would therefore not populate our
mirror table through webhooks.

**The free-plan cap is one webhook per environment.** The pricing table reads
"Webhooks | 1 per environment | Unlimited | Unlimited | Unlimited", and the Free
plan bullet list says "1 webhook". The docs page says only "Webhook limits apply if
you are on the Kinde free plan" and links to pricing. This is a real design
constraint, not a nuisance: with one endpoint per environment we must register a
single multiplexing handler subscribed to every event we care about
(`user.created`, `user.updated`, `user.deleted`) and dispatch internally. That is a
better design anyway, but it is forced, not chosen. With two environments
(production and development, both on Free) we get one webhook each.

### Delivery guarantees

[About webhooks](https://docs.kinde.com/integrate/webhooks/about-webhooks/) is
unusually specific, and the guarantees are at-least-once with a long tail:

- **Retry.** "If Kinde fails to receive a 200 response from your endpoint, Kinde
  operates a back-off retry policy." The schedule is approximately: immediately,
  then 5 seconds, 30 seconds, 2 minutes, 10 minutes, 1 hour, 4 hours, then every 12
  hours until 36 hours.
- **Auto-disable.** "Webhooks that fail consistently for 72 hours are automatically
  disabled", with an email notification. This is the failure mode to guard: a
  Cloud Run service down for three days comes back with its webhook switched off
  and no queue behind it.
- **Signature.** The request content-type is `application/jwt` and the body is "a
  JWT token that is signed by Kinde", verified against
  `https://<your_subdomain>.kinde.com/.well-known/jwks`. The page does not name the
  algorithm in prose, but the example token's header decodes to **RS256** — the same
  algorithm and the same JWKS endpoint as the access tokens, so one verifier serves
  both. Kinde publishes a helper package, `@kinde-oss/webhook`.
- **Replay protection.** The payload carries a `timestamp` attribute; because the
  payload is a signed JWT, checking it prevents replay. The page states no
  acceptable window, so we choose one. Each request also carries a `webhook-id`
  header usable as an idempotency key. Kinde advises returning 2xx quickly and
  making processing idempotent.
- **Manual redelivery.** Not documented. `GET /api/v1/events/{event_id}` retrieves
  an event but the page does not say it redelivers. **What would settle it:**
  Kinde support, or observing the dashboard's webhook log. Given the 36-hour retry
  window and the 72-hour auto-disable, a missed event after auto-disable has no
  documented recovery path other than reconciling against the Management API.

### JIT provisioning as the belt to the webhook's braces

The pricing table lists **"Just-in-time user provisioning | Included"** on the Free
plan. Combined with the bearer token our API already validates on every request,
this gives the robust pattern: upsert the local user row from the verified token's
`sub` on first sight, and treat webhooks as the channel for deletion and profile
updates rather than as the sole source of truth. That removes the webhook from the
critical path of sign-up entirely.

### Can deletion originate in our own API?

**Yes.** Deletion can start on either side.

- **From our side:** `DELETE /api/v1/user` on the Management API, requiring the
  `delete:users` scope
  ([M2M scopes](https://docs.kinde.com/developer-tools/kinde-api/about-m2m-scopes/)).
  Authentication is an M2M application using `grant_type=client_credentials`
  against `https://<YOUR_DOMAIN>/oauth2/token` with
  `audience=https://<your_business>.kinde.com/api`
  ([Connect to Kinde's API](https://docs.kinde.com/developer-tools/kinde-api/connect-to-kinde-api/)).
  Dashboard-generated tokens are "for testing only" and must not be embedded in
  client-side code or long-lived jobs.
- **From Kinde's side:** the admin area, which fires `user.deleted` to our webhook.
  [Delete or suspend users](https://docs.kinde.com/manage-users/access-control/delete-or-suspend-users/)
  says the same session behaviour applies whether the user is deleted "in the Kinde
  admin area or through the Management API".

So the cascade can be driven from our own account-deletion endpoint: call `DELETE
/api/v1/user`, then delete the local row and let Postgres cascade. The webhook
then arrives as a duplicate, which the idempotency key absorbs.

**Two semantics to get right.**

- **Deletion is permanent:** "Deleting a user is a permanent action and cannot be
  undone." Sessions end immediately and refresh tokens are invalidated, but
  **access tokens already issued remain valid until they expire** — and the default
  is 24 hours. Our API must not treat a valid signature as proof the account still
  exists for destructive operations; shortening the access-token lifetime narrows
  this window materially. This is an argument for configuring the access token down
  from 24 hours regardless of anything else.
- **`is_delete_profile`:** two Kinde **community** threads (not official docs) say
  that without `is_delete_profile=true` the DELETE removes the user's login but
  leaves the profile record holding the original id — which then collides if the
  same user is recreated — and that a `DELETE` call needs an explicit `Accept:
  application/json` header or it fails with an invalid-accept-header error. Both are
  community guidance, one roughly 689 days old. **Flagged as non-primary.** The
  official Management API reference page at `docs.kinde.com/kinde-apis/management/`
  renders its endpoint list client-side and returned only navigation to a fetch, so
  the parameter could not be confirmed from Kinde's own reference. **What would
  settle it:** reading the rendered reference in a browser, or one real DELETE call.
  It matters: a "deleted" account that blocks re-registration is a visible bug.

---

## 3. Client SDK maturity

### SvelteKit: first-party, actively maintained, Svelte-5-ready — and it assumes a server

This is the angle the ticket flagged for extra care, and the answer splits cleanly
in two: the SDK is in far better shape than "exists on paper" suggests, **and** it
is unusable in the shape the client currently has.

**It is real and current.** `@kinde-oss/kinde-auth-sveltekit`, published by Kinde
(`engineering@kinde.com`, `kinde-oss` GitHub org), MIT licensed:

| Fact | Value |
| --- | --- |
| Latest version | **2.6.0**, published **2026-10-28** |
| First published | 2023-12-20 |
| Recent cadence | 2.3.0 (2026-05-14), 2.3.1 (06-18), 2.4.0 (07-31), 2.5.0 (09-03), 2.6.0 (10-28) |
| Last repo commit | 2026-11-02 (`chore(deps): update dependency svelte to v5.57.3`) |
| Open issues | 6 total, of which 2 are dependency bots |
| Peer deps | `svelte: ^4.0.0 \|\| ^5.0.0`, `@sveltejs/kit: ^2.49.5 \|\| ^3.0.0` |
| Module format | `"type": "module"` — **ESM only** |
| Types | `./dist/index.d.ts`, with a separate `./components` entry point |
| Node | the docs page states Node 18.16.x or newer as the only version requirement |

**Svelte 5 is settled.** The peer range admits Svelte 5, the dev dependency is
`svelte: ^5.0.0`, Renovate is actively bumping it (5.57.3 on 2026-11-02), and the
dev stack is `@sveltejs/kit: ^3.0.0`, `vite: ^8`, `vitest: ^5`, `svelte-check: ^4`,
`eslint: ^10`. It is built with `svelte-package` and `publint`. This is not a
stale package; it is tracking SvelteKit 3 ahead of its own stated peer floor. No
deprecation notice appears anywhere.

**But it assumes a server, structurally.** The
[SvelteKit SDK docs](https://docs.kinde.com/developer-tools/sdks/backend/sveltekit-sdk/)
place it under **backend** SDKs, and its documented setup is server-side
throughout: implement `sessionHooks` in `src/hooks.server.ts`, add a `+server.ts`
route handler for the callback, and a `+layout.server.ts` load function. The repo
confirms it: `src/lib/` contains `hooks/sessionHooks.ts`, `sessionStorage/`, and a
`KindeSDK.ts`, and the components are `LoginLink.svelte`, `LogoutLink.svelte`,
`RegisterLink.svelte`, `PortalLink.svelte`, `SwitchOrg.svelte` — links that navigate
to server routes, not a browser-side client. Its test env file wants a
`KINDE_CLIENT_SECRET` and a `KINDE_COOKIE_DOMAIN`: it is a confidential client.

The sharpest evidence is Kinde's own open issue
[#60, "Feature request: Allow getting the token in the browser"](https://github.com/kinde-oss/kinde-sveltekit-sdk/issues/60),
opened **2024-12-16** and still open on 2026-11-08 with **zero comments**. The
reporter's use case is precisely ours: "My use-case is building an API client for a
different backend, using the auth token from Kinde for authentication and
authorization. I can't use this library in the browser so I can't use
`getToken()`". Two years, no response. Related open issue
[#59](https://github.com/kinde-oss/kinde-sveltekit-sdk/issues/59) reports
non-SvelteKit-style environment variable access, and
[#30](https://github.com/kinde-oss/kinde-sveltekit-sdk/issues/30) reports SvelteKit
on Cloudflare unsupported — both open since 2024.

A documented limitation worth noting even in the server shape: under "Using dynamic
callback URLs" the docs say the SDK "does not build different values per request",
so multi-tenant and per-organization callback URLs are not supported out of the box.

**The coupling, stated plainly.** If the client stays a static SPA
(`adapter-static`, `ssr = false`), the SvelteKit SDK is the wrong package and the
right one is **`@kinde-oss/kinde-auth-pkce-js`** — latest **4.5.3**, published
**2026-11-04**, typed, with `.` and `./utils` export entries, which is the vanilla
browser PKCE client that option 1 of the SPA page describes. That is a perfectly
good answer; it is simply a *different* SDK, and we would lose the SvelteKit
ergonomics (the `<LoginLink>` components, the server session) entirely. If the
client gains a server, the SvelteKit SDK becomes the natural choice and the
bearer-token question partly dissolves, because the SvelteKit server could hold the
session and mint calls to our API.

**So this candidate does couple to
`Client Issues/client-half/issues/13-spa-or-server-rendered`** — but weakly, and
not fatally in either direction. Both shapes have a maintained first-party package
from Kinde; the decision picks which one. That is a materially better position than
Neon's, where no SvelteKit SDK is listed at all.

### Server SDK for the Node API on Cloud Run

`@kinde-oss/kinde-typescript-sdk`, latest **2.16.0**, published **2026-10-29**,
`engines: {"node": ">=20"}`, types at `dist/types/index.d.ts`. Node 26 satisfies
`>=20`. It declares no `"type": "module"`, so it ships CJS with type declarations;
an ESM-only API would consume it through Node's CJS-ESM interop rather than native
ESM. **Unverified by measurement:** whether the package's export map is clean under
a `"type": "module"` project on Node 26. A one-line import in a scratch project
would settle it.

Worth noting that our API may not need this SDK at all. The job is verifying an
RS256 JWT against a published JWKS, which `jose` does in a dozen lines with no
vendor coupling — and Kinde's own verification page recommends no particular
library. The SDK earns its place only for Management API calls, where
`@kinde/management-api-js` (latest **0.20.0**, 2026-10-19, ESM, typed) is the
dedicated package — though a `0.x` version number is worth registering.

Supporting packages are all current: `@kinde/js-utils` **0.32.2** (2026-10-23,
ESM). The whole family was published within the last three weeks of the read date.

---

## 4. Email sign-in and the sender

**Both sign-in methods are on the Free plan, Resend is explicitly documented as the
SMTP sender, and it is free — but Kinde verifies by OTP code, not by link.**

**Methods.** The pricing table's Authentication section lists, for the Free plan:
"Email (with password) | Included" and "Email (passwordless) | Included". Username
authentication and social sign-on are also Included (social is out of scope per the
parent map). "MFA via email" and "MFA via Authenticator app" are Included on Free;
SMS is capped at 10 on Free. Phone passwordless on Free reads "BYO provider to
remove limit | 10 SMS included".

**Resend as the sender — documented by name, on the Free plan.** Kinde publishes a
dedicated guide,
[Kinde and Resend for custom SMTP](https://docs.kinde.com/integrate/third-party-tools/kinde-resend-custom-smtp/),
with concrete values: host `smtp.resend.com`, port **465**, username **`resend`**,
password = the Resend API key, with the sending domain verified in Resend. In Kinde
it is configured under *Settings > Environment > Messaging > Email Sender* by
enabling "Use custom sender" and entering a sender address on the verified domain.
The pricing table lists **"Custom email provider | Included"** on Free, and
**"Customize email content and sender | Included"** on Free. Kinde also publishes a
Mailgun guide, so this is a general SMTP capability, not a Resend special case.

**Requirements and limits.**
[Customize email sender](https://docs.kinde.com/get-started/connect/customize-email-sender/):
the provider must support "user/password sign in and TLS", and **"You can only have
one email sender set up in Kinde"** — one sender per environment, which is fine for
one app. Per-organization custom senders are **Scale only**, which we do not need.

**What the custom sender covers, and what it does not.** From your address: "Sign up
and sign in emails", "One-time passcode (OTP) emails", and "Password reset codes".
**Still from Kinde regardless:** "Invitation to join business team" and "Warnings
and notifications of data export". Both exceptions are operator-facing, not
end-user-facing, so they are harmless.

**Verification links — the direct comparison with Neon.** Ticket 17 found Neon's
shared sender cannot send verification links at all.
[Email deliverability in Kinde](https://docs.kinde.com/authenticate/authentication-methods/email-deliverability/)
indicates that Kinde sends **one-time passcodes (OTPs) rather than magic links**, so
verification rests on codes. Read carefully, this makes the question moot rather
than answering it in Kinde's favour: Kinde does not appear to depend on verification
*links* anywhere, so there is no link-sending capability to lose — but equally, if
we specifically want a click-a-link verification flow, the docs do not show one.
**Unverified:** no page enumerates the exact email templates and whether any
contains a tokenised URL. **What would settle it:** enabling email passwordless in
a trial business and reading the email that arrives. Flagging it as a real
difference in flow design, not a defect.

By default "all emails are sent from @kinde.com", and Kinde itself recommends
configuring a custom sender before going live: "You'll want to configure this before
your production environment goes live." Rate limits on the shared sender are not
documented.

---

## 5. Free tier and the cliff

**Read on 2026-11-08 from `kinde.com/pricing`. The page's only self-dating is its
footer, `© 2026 Kinde Australia Pty Ltd`; it carries no "last updated" line.** The
page also states "Monthly prices shown above are indicative and will vary monthly
based on actual usage."

| Plan | Base price (USD/mo) | MAU included | Extra MAU |
| --- | --- | --- | --- |
| **Free** | **$0** ("forever") | **10,500 included free** | **no rate published** |
| Pro | $25 | 10,500 included free | $0.0175 ($0 for billed users) |
| Plus | $75 | 10,500 included free | $0.0163 ($0 for billed users) |
| Scale | $250 | 10,500 included free | $0.0151 ($0 for billed users) |
| Enterprise | custom | volume discounts | — |

**The free MAU allowance is 10,500 on every plan, including Free.** No credit card
is required. Any remembered figure of 7,500 is stale — the ticket's warning that
Kinde has repriced is correct, and the repricing moved in our favour.

### What counts as an MAU

[Check your MAU and MAO](https://docs.kinde.com/manage-your-account/your-data/check-your-mau/)
gives the definition the pricing page omits:

- "Kinde counts one MAU for every user who is active during a billing period."
- "A user is active if they have been issued at least one access token."
- "The same user counts as one MAU no matter how many times they sign in."
- "If a user is created and deleted before signing in, they are not counted in MAU."
- Window: the monthly billing period.

The pricing FAQ adds: "Do you charge for inactive or test users? No, Kinde only
charges for active users. Inactive and test users do not count toward your billable
usage." And footnote 2: "We don't double-dip. You don't pay MAU for any customer
you charge more than USD $4/month using Kinde."

**Monthly active organizations (MAO)** are counted separately: an organization is
active if it "has at least two users, and at least one of those users is active
during the billing period", and "Organizations containing a single active user are
not counted". The Free plan includes **5 MAO**; Pro includes 50 at $0.50 per extra.
For a single-user app, MAO is structurally zero — a one-user organization is never
counted — so this limit cannot bind.

### What exactly triggers the first charge

Nothing, at this project's scale — and the constraint is a **ceiling, not a meter**.
This is the important structural point and it is an inference from the table, so it
is stated as such.

The Free column publishes **no per-extra-MAU rate**. Every paid column does. The
Pro plan's own bullet list is what makes the reading unambiguous: Pro's selling
points include **"Uncapped MAU"**, "Uncapped organizations", "Uncapped M2M tokens"
and "Unlimited webhooks". Free is therefore *capped*, not metered: exceeding 10,500
MAU does not generate a bill, it requires an upgrade. The pricing FAQ's general
statement — "If you exceed your included limits, overages are billed automatically
at transparent, published rates" — cannot apply to Free MAU, because no rate is
published for it. The MAU docs page says only that free-plan users "can see when
[they] are approaching or exceeding free plan limits", which is consistent with a
soft warning rather than a charge.

**$0 is therefore safe by construction: a Free Kinde business has no billing
relationship and no published overage rate, so it cannot generate an unexpected
charge.** That is a materially different risk profile from GCP, which per ADR 0004
has no hard spend cap.

**Unverified by measurement:** what Kinde actually does at MAU 10,501 on Free —
throttle, block new sign-ins, or prompt an upgrade. **What would settle it:** Kinde
support, or the terms of service. At one user it is irrelevant; it only matters if
the app succeeds, and by then $25/mo is not the binding concern.

### The cost of falling off the free tier

**$25/month, for Pro.** That is the figure the rubric asks for. For it we would get
uncapped MAU, unlimited webhooks (removing the one-per-environment constraint),
unlimited custom roles and permissions, unlimited feature flags and properties, API
keys, BYO SMS provider, Kinde branding removal, and a SOC 2 attestation report.

### What the Free plan does *not* include

Relevant to this project: **passkeys** (Pro), **custom OAuth2 connections** (Pro),
**remove Kinde branding** (Pro — so Kinde branding appears on the hosted auth
screens), **"Require policy acceptance on sign up"** (Pro), **preview mode for
custom pages** (Plus), Google Analytics (Pro), Hotjar (Plus), SCIM (Scale), and
advanced application secret rotation (Plus). **Audit logs are 1 day on Free** (7
days on Pro, 14 on Plus, 30 on Scale) and runtime logs for custom pages are 1 hour.
Free also caps **2 custom roles and 10 permissions**, **10 feature flags**, **5
custom properties**, and **2 environments (production and development)** — Pro also
has 1 production / 1 non-production, charging $5 per extra.

For a single-user squad planner, the only one of these that stings is the 1-day
audit log window, and the Kinde branding on the sign-in screen.

There is also a separate 0.7% per-transaction platform fee on Kinde's **billing**
module. We do not charge customers, so it never applies. Worth noting only because
it is why Kinde's MAU allowance is so generous: Kinde's business model is the
billing module, and authentication is the loss leader. That is a strategic risk
(the generous tier exists to upsell a product we will never buy) rather than a
documented one.

---

## 6. The exit path

**No self-host option, as the ticket expected. But the export is better than
feared: password hashes do come out, with their algorithm and salt configuration,
and the export is free on every plan.** This is Kinde's second-strongest showing.

### Self-hosting

None. The pricing page offers a "Dedicated infrastructure option" only on
Enterprise with Kinde Care for Enterprise+ — dedicated hosting by Kinde, not
software we run. Kinde is a hosted service, period.

### What the export yields

[Export your data](https://docs.kinde.com/manage-your-account/your-data/exporting-data/)
is specific. The export is **NDJSON**, in three files:

- **`users.ndjson`** — `id`, `email`, `phone`, `username`, `first_name`,
  `last_name`, `created_on`, `identities` (each with `type`, `identity`,
  `provider`), `external_id`, `business_code`, `organizations`, `email_verified`,
  and **`password`**. Required fields are `id`, `email`, `created_on`, `identities`,
  `business_code`, `organizations`, `email_verified`. The schema sets
  `additionalProperties: false`.
- **`organizations.ndjson`** — `name`, `created_on`, `business_code`,
  `organization_code`.
- **`access_requests.ndjson`** — people who used the Request Access page but are not
  yet users.

**Password hashes: yes.** The `password` object contains **`hashed_password`**,
**`hashing_algorithm`** and **`hashing_config`**, the last carrying salt and salt
location. bcrypt is the documented example. The page states "Plain text passwords
are never stored by Kinde for security purposes" — the hashes are what comes out,
which is exactly what a migration needs. Kinde's import-side guides list bcrypt,
sha256, md5, pbkdf2, Firebase scrypt and ASP.NET Identity v2 as supported hash
types, which indicates the algorithms in circulation.

**So an exit does not force every user to reset their password** — the rubric's
sharpest worry about this candidate. Any destination that can verify a bcrypt hash
with a supplied salt can accept these users directly. That said, the destination has
to *accept* an imported hash; Kinde's guides cover migrating *into* Kinde, not out,
and if a future provider only accepts its own hashing scheme the hashes are useless
regardless of Kinde. Kinde's own migration advice for that case — drip-feed
migration (users rehash on next login) or a hard cutover for small user bases — is
the fallback, and at our scale a hard cutover is trivial.

### The friction on the way out

The hash export is deliberately awkward, which is a security feature and an
operational cost at the same time:

- **Owner only.** "only team members who are **Owners** can export data."
- **Two export modes.** "All data (except passwords)" needs only an emailed
  confirmation code. **"All data"** — the one with hashes — triggers an approval
  process: a request goes to all business owners, who have **24 hours** to review
  and may reject it; then after a **further 24-hour wait** an owner approves with a
  one-time code; the requester then gets download instructions and a **second**
  one-time code. A pending request can be cancelled from the Business Information
  page.
- **Encrypted, one-time download.** Full exports are "encrypted using AES-256-CTR"
  and "can only be decrypted if you have the unique Key and Initialization Vector
  (IV) provided during download". The page warns "Note that this is the only
  opportunity to download" — getting the file again means a whole new request. The
  owner is emailed when the download occurs.

Practical consequence: a password-bearing export takes **at least 48 hours** of
wall-clock waiting, and losing the Key/IV or fumbling the single download means
starting over. Plan an exit as a scheduled, rehearsed operation, not a same-day
one. The pricing table lists **"Self-serve export of data | Included"** on all four
plans and **"Self-serve import / migration | Included"** on all four, so neither is
paywalled.

### One vendor-page conflict

Kinde's
[authentication FAQ](https://docs.kinde.com/authenticate/about-auth/kinde-authentication-faq/)
states that passwords are never exposed to your application or to Kinde
administrators. The export page (both read 2026-11-08) documents an owner-approved
hash export. Recorded rather than resolved; the reconciling reading is that
*plaintext* is never exposed while *hashes* are, under approval, which is what both
pages literally say. Not a material conflict, but noted because recording them was
the instruction.

### What migrating away actually costs

Low, and lower than any candidate holding users outside Postgres has a right to be.
The protocol surface is standard OIDC — `/oauth2/auth`, `/oauth2/token`,
`/.well-known/jwks`, RS256, PKCE — so our API's token verification is portable with
an issuer and JWKS URL change. Users and their hashes export. The costs that remain
are: the 48-hour export ritual; rewriting whatever SDK integration the client chose;
reproducing the webhook handler against a new event vocabulary; and the fact that
every Kinde `sub` becomes a dead identifier, so the local mirror table needs a
remapping migration keyed on email. That last one is the real cost and it is a
one-off migration, not an architectural rewrite.

**One irreversible choice at sign-up:** the data region "cannot be changed later"
(see item 7). Choosing it wrong means a full migration, not a setting change.

---

## 7. GCP interaction

**None. Nothing in Kinde touches the Cloud Run deployment or the GCP billing
account.** This is the whole answer to the rubric item, and it is a clean pass.

Kinde is reached over HTTPS from both halves: the browser redirects to the hosted
auth pages, and the API fetches `/.well-known/jwks` and calls
`/api/v1/*`. There is no VPC requirement, no connector, no GCP-side identity
binding, no marketplace integration, no shared quota, and nothing billed to a
Google billing account. The per-billing-account allowance coupling that ADR 0003
rejected in Supabase and that ADR 0004 accepted at smaller stakes for Secret
Manager **does not extend here at all**: Kinde's own quotas are per Kinde business,
and a Kinde business is independent of any Google account. Ticket 18's open question
on GCP billing account scope is untouched by this candidate.

Two second-order interactions are worth recording.

**Secret Manager pressure.** ADR 0004 notes the free allowance of **6 active secret
versions per billing account**, with disabled versions still counting. Kinde adds
secrets to that budget: at minimum an M2M client secret for Management API calls,
and in the server-rendered client shape also a `KINDE_CLIENT_SECRET` for the
SvelteKit confidential client. A browser-side PKCE SPA needs no secret at all —
`client_id`, issuer and redirect URI are all public — so **the SPA shape consumes
zero Secret Manager versions for authentication** and the server shape consumes at
least one more. That is a small, concrete argument the SPA-or-server-rendered
decision can use. Either way, superseded versions must be *destroyed*, not
disabled.

**Region, and it is irreversible.**
[Supported data regions](https://docs.kinde.com/get-started/learn-about-kinde/supported-data-regions/)
lists five: Sydney, Dublin, **Oregon (USA)**, London and Quebec. "Choice of data
residency" is listed as Included on the Free plan. **Oregon is available**, which
matches ADR 0003's `aws-us-west-2` Neon region and ADR 0004's `us-west1` Cloud Run
region — so all three components can sit in the same metro and the JWKS fetch and
Management API calls are a short hop.

The critical constraint: "Once selected, you cannot change the data region of your
business within Kinde", and the same applies to the chosen Kinde subdomain — "These
details cannot be changed later." The region and subdomain are chosen at sign-up,
before anything else, and are permanent. If this candidate is chosen, **pick Oregon
and pick the subdomain deliberately**; there is no undo. Kinde's privacy policy
separately notes that Kinde may store personal information in Australia and
overseas including Ireland, the UK and the US, so the region choice governs the
user data store rather than every byte Kinde holds; the security page says the only
data replicated between regions is backend business metadata and that user data
stays in its original region, with failover within a region rather than across. The
security and sub-processor pages are the oldest sources used here (roughly 880–945
days by search metadata), so the five-region list may have grown.

---

## Summary against the rubric

| # | Item | Verdict |
| --- | --- | --- |
| 1 | Separate FE/BE domains | **Pass, documented.** PKCE SPA + RS256 bearer token to a separate API is option 1 on Kinde's own SPA page, with no domain restriction. Custom domain **not required** but **free on every tier** and the recommended production setup. Cookie-sharing restriction exists only in option 2. Access token defaults to 24h — shorten it. |
| 2 | FK cascade | **Workable, with work.** User lives in Kinde; needs a mirror row. `user.deleted` webhook exists, signed RS256 JWT, 36h back-off retry, 72h auto-disable, `webhook-id` idempotency key, `timestamp` replay check. **Free plan: 1 webhook per environment** — forces one multiplexing handler. JIT provisioning Included on Free. Deletion can originate from our API via `DELETE /api/v1/user`. |
| 3 | SDK maturity | **Good, with a fork in the road.** `@kinde-oss/kinde-auth-sveltekit` 2.6.0 (2026-10-28) is first-party, Svelte-5-ready, ESM, typed, actively maintained — **but server-only** (issue #60 open 2 years, no reply). Static SPA must use `@kinde-oss/kinde-auth-pkce-js` 4.5.3 instead. Server SDK `@kinde-oss/kinde-typescript-sdk` 2.16.0, `node>=20`, CJS. |
| 4 | Email and sender | **Pass.** Email+password and email passwordless both Included on Free. Resend documented by name as custom SMTP (`smtp.resend.com:465`, user `resend`), Included on Free. Verification is by **OTP code, not link**. |
| 5 | Free tier and cliff | **Strong pass.** **10,500 MAU free, $0 forever, no card.** MAU = one access token issued in the period. Free appears **capped, not metered** (no published overage rate; Pro sells "Uncapped MAU"), so $0 cannot become a surprise bill. Cliff = **$25/mo Pro**. |
| 6 | Exit path | **Pass, better than expected.** No self-host. NDJSON export **includes password hashes with algorithm and salt config**, free on all plans — but owner-approved, ≥48h wall clock, AES-256-CTR, **one-time download**. |
| 7 | GCP | **No interaction.** No VPC, no shared quota, no GCP billing coupling. Oregon region available (matches ADRs 0003/0004) but **region and subdomain are permanent**. Adds 1+ Secret Manager version in the server shape, **zero in the SPA shape**. |

## Open questions no documentation settled

1. **Does cross-registrable-domain PKCE refresh work cleanly with the vanilla JS
   SDK?** Kinde's React FAQ admits a known `invalid_grant` silent-refresh bug with
   custom domains and httpOnly cookies, and no page covers a genuinely
   cross-registrable-domain SPA. *Settled by:* a spike with a trial Kinde business,
   a custom domain, and an SPA on a different host. **Do this before choosing.**
2. **Does `DELETE /api/v1/user` need `is_delete_profile=true` to free the id for
   re-registration?** Only community sources say so. *Settled by:* the rendered
   Management API reference, or one real delete-then-recreate cycle.
3. **What happens at MAU 10,501 on Free?** No page says. *Settled by:* Kinde support
   or the terms of service. Irrelevant at current scale.
4. **Can a Management API token be issued against a custom domain host?** Two Kinde
   pages conflict, both read 2026-11-08. *Settled by:* one `client_credentials` call.
   Low stakes — use the subdomain.
5. **Is manual webhook redelivery possible after a 72-hour auto-disable?** Not
   documented. *Settled by:* Kinde support or the dashboard's webhook log. Matters
   for the cascade's reliability story.
6. **Do any Kinde emails contain a verification link rather than a code?** The
   deliverability page indicates OTP codes throughout. *Settled by:* enabling email
   passwordless in a trial business and reading the email.

## Where this contradicts or informs the ADRs

- **ADR 0003's choice of Managed Better Auth** rests on the user record living
  inside Postgres so the `on delete cascade` in ADRs 0001 and 0002 stays a foreign
  key. Kinde does not preserve that property and never will — it is hosted identity
  with no database we own. Choosing it accepts a mirror table, a webhook handler and
  JIT provisioning as permanent application code. What Kinde offers in exchange is
  the thing ADR 0003's choice could not demonstrate: the separate-domain topology,
  documented rather than roadmapped.
- **ADR 0004's deliberate non-decision on where the client is hosted** is touched
  but not forced. Kinde has a maintained first-party package for each shape. The
  SPA shape additionally consumes zero Secret Manager versions, which is a small
  point in its favour against ADR 0004's 6-version free allowance.
- **No figure here contradicts ADR 0004's cost model.** Kinde adds $0 at this scale
  and introduces no GCP coupling.
