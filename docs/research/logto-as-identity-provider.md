# Logto as the identity provider

Research findings for `$FM_VAULT/Server Issues/server-half/issues/24-research-logto.md`,
one of six candidate studies behind the identity-provider re-decision (ticket 27).
Facts and citations only. This file decides nothing and provisions nothing.

- **Researched:** 2026-11-08. Every page below was read on that date. Logto's docs
  pages carry no "Last updated" line, so the read date is the only date available for
  them; blog and licence sources carry their own dates and those are given.
- **Sources:** `docs.logto.io`, `logto.io` (pricing and plan pages),
  `openapi.logto.io`, `blog.logto.io`, the `logto-io/logto` repository on GitHub, and
  the npm registry for SDK versions and dependency ranges. Primary sources only.
- **Not verified by observation:** no Logto tenant was created, no OSS instance was
  deployed, no token was issued or introspected. Items that only a provisioned tenant
  can settle say so.
- **Out of scope by the parent map:** social sign-in. Logto's connector breadth is
  not assessed and earns it nothing here.

---

## The headline

Logto answers the rubric's decisive item **in the standard OIDC way and without
qualification** — unlike the Neon conflict that opened this re-decision, there is no
roadmap language and no cookie-domain caveat, because the mechanism is a bearer JWT
and nothing rides on a cookie. And item 6, this candidate's reason for being in
scope, is **genuinely real**: plain MPL-2.0, one container, one Postgres database, no
licence key.

But the two findings collide in a way the ticket did not anticipate:

> **Logto Cloud's free *production* tier registers zero API resources.** An API
> resource is exactly the object that makes the decisive topology work — it is the
> audience that turns the access token from an opaque string into a verifiable JWT.
> So on Logto Cloud, the project's own topology sits behind the **$24/mo Pro plan on
> day one**, at one user, with no MAU growth required. The cliff is not somewhere out
> at scale; the project starts over it.

Which inverts the usual reading of item 6. Self-hosting is not merely the escape
hatch that makes adoption a two-way door — on Logto it is **the only $0 door**, and
the two-way-door argument has to carry the whole adoption, not just the exit.

There is one documented workaround that keeps Logto Cloud free, recorded under item 1
below (opaque tokens plus introspection). It costs a network round-trip to Logto on
every authenticated request and is a real architectural concession, not a formality.

---

## 1. Separate frontend and backend domains — the decisive item

**Documented and supported, not a roadmap item.** An SPA on one registrable domain
talking to an API on another is Logto's ordinary case, and it is described in the
present tense throughout. No page found says otherwise, and no page found carries
"coming soon" language on this topology. Nothing depends on a cookie being shared
between domains, because the credential the API sees is a bearer token in an
`Authorization` header.

### The mechanism

**Flow.** Authorization Code with PKCE. SPAs are registered as the `SPA`
application type, which Logto treats as a **public client**: no app secret is issued,
and Logto states it protects public clients with "PKCE, strict redirect URI/CORS
validation, short-lived access tokens, and refresh-token rotation"
(`docs.logto.io/integrate-logto/application-data-structure`, read 2026-11-08).

**Getting a JWT for our API.** The API must be registered as an **API resource** with
a resource indicator — "a URI that uniquely identifies the target API or service being
requested". The SPA then lists that indicator in the SDK's `resources` config, and the
`resource` parameter (RFC 8707) is sent on both the authorization request and the
token exchange:

```js
resources: ['https://api.example.com'],
```

```js
const accessToken = await logtoClient.getAccessToken('https://api.example.com');
```

Logto's own warning: "The resource parameter must exactly match the API identifier
(resource indicator) you registered in Logto"
(`docs.logto.io/authorization/api-resources`, read 2026-11-08).

**Token format.** With a resource named: "Logto issues JSON Web Tokens (JWTs) as
access tokens for global API resources" (same page). **Without one: "if no resource is
specified, Logto will issue an opaque access token instead of a JWT"**
(`docs.logto.io/concepts/opaque-token`, read 2026-11-08). This is the hinge of the
whole item — see the free-tier collision below.

**Algorithm.** Not stated as a named algorithm on the validation page. Logto's signing
keys page says only that it uses "EC (elliptic curve)" or "RSA" for OIDC private keys,
and that "By default, Logto uses the elliptic curve (EC) algorithm to generate digital
signatures"; the algorithm is selectable at rotation, which also lets you switch EC to
RSA (`docs.logto.io/developers/signing-keys`, read 2026-11-08). The Python example on
the validation page passes `algorithms=['RS256']`, which is an example and not a
statement of the default — **a mild internal inconsistency in Logto's own docs**, and
the kind of thing a provisioned tenant settles in one call to the JWKS endpoint.
Not settled by documentation: the exact `alg` value a default tenant signs with.

**What the API validates.** Signature against the tenant JWKS; `iss` matches the
tenant issuer; `aud` matches the API resource indicator; not expired; required scopes
present in the space-separated `scope` claim. Discovery is at
`https://<endpoint>/oidc/.well-known/openid-configuration`, JWKS at
`https://<tenant>.logto.app/oidc/jwks`, issuer `https://<tenant>.logto.app/oidc`.
Logto says it does not let you customise the JWKS URI or issuer, but advises against
hardcoding them (`docs.logto.io/authorization/validate-access-tokens`, read
2026-11-08).

**Lifetimes.** Access token expiry is a per-API-resource setting, **default 3600
seconds**, a required field. Refresh tokens: rotation is on by default and for public
clients (SPAs) Logto "rotates the refresh token on every refresh token request".
Refresh token TTL **defaults to 14 days, maximum 180 days**, and critically — "TTL
refreshment is unavailable in single-page applications (SPAs) for security reasons",
so in an SPA the refresh token's lifetime is **fixed from original issuance** and
token requests do not extend it. The refresh chain may be rotated only within one year.
Grant TTL defaults to 180 days; when the grant expires, refresh fails regardless of
rotation. `offline_access` is what lets the refresh TTL setting take effect at all —
without it the refresh token is bound to the user session's fixed 14-day TTL
(`docs.logto.io/docs/references/resources/` and
`docs.logto.io/developers/sdk-conventions/platform-sdk-convention`, read 2026-11-08).

Practical consequence for this project: a signed-in SPA user is silently signed out
**14 days after first sign-in** on defaults, not 14 days after last use. Raising the
refresh TTL toward 180 days is a configuration change, not a code change, but it is a
deliberate decision someone has to make.

**Cookies.** None required cross-domain. The browser SDK's only documented storage
statement is that `signOut()` "will clear all the Logto data in memory and
localStorage if they exist" (`docs.logto.io/quick-starts/vanilla-js`, read
2026-11-08), which implies `localStorage`. Logto does not state where the refresh
token is stored or how it is protected — **a documentation gap worth noting**, since a
refresh token in `localStorage` is the standard SPA XSS exposure. What would settle
it: reading `@logto/browser` 3.1.2's storage implementation, or inspecting
`localStorage` in a provisioned tenant.

**CORS.** Each application carries a "CORS allowed origins" list — "a list of
permitted origins from which an application can make requests to the Logto service.
Any origin that is not included in the allowed list will not be able to make requests
to the Logto service" (`docs.logto.io/integrate-logto/application-data-structure`,
read 2026-11-08). So the client's origin is registered once in the Logto console; our
own API's CORS for the client is a separate matter Logto does not touch.
**Not settled by documentation:** no page found states explicitly that `/oidc/token`
itself honours that per-application origin list. It must, for any browser SDK to work
at all, but Logto does not say so in writing. One preflight against a provisioned
tenant settles it.

One Cloud-only wrinkle: **"Custom domains can't be used for token requests"**
(`docs.logto.io/integrate-logto/interact-with-management-api`, read 2026-11-08). A
custom auth domain therefore does not fully remove the `*.logto.app` hostname from the
browser's network traffic.

### The free-tier collision

Logto Cloud's **Free production plan shows a dash — not a number — for API
resources**: the pricing table's row reads "Resource count / The number of API
resources registered in Logto / `-` (Free) / `3 included`, `$4 each extra` (Pro)"
(`logto.io/pricing`, read 2026-11-08).

Chain the two facts together and the result is sharp: no API resource means no
`resource` parameter to send, which means **Logto issues an opaque access token, and
our Cloud Run API cannot validate it locally.** The documented topology works; the
*free* documented topology does not.

**The workaround, and its cost.** Opaque tokens are not useless — Logto documents an
introspection endpoint: "Logto provides an introspection endpoint that can be used to
validate opaque tokens. By default, the introspection endpoint is
`/oidc/token/introspection` and accepts `POST` requests", with client authentication by
HTTP Basic or POST parameters (`docs.logto.io/concepts/opaque-token`, read
2026-11-08). The free plan includes **1 machine-to-machine app**, and a September 2025
pricing update states you "always have one M2M role outside the Free plan quota", so
the credentials to call introspection exist on the free plan.

So a $0 Logto Cloud path exists: the SPA holds an opaque token, and the Cloud Run API
introspects it on each request. What it costs:

- **A synchronous network hop to Logto inside every authenticated request**, on top of
  ADR 0004's two existing cold starts (Cloud Run's and Neon's). The sign-in path is
  already the one the design note flagged as latency-sensitive.
- **Logto becomes a hard runtime dependency of every request**, not just of sign-in.
  Stateless JWT validation fails open on a Logto outage only for new sign-ins; this
  fails closed on everything.
- Caching introspection results claws the latency back and reintroduces revocation lag.
- It also runs against the grain of what Logto itself says: the RBAC page describes
  clients omitting `resource` as a case where issuing opaque tokens "can complicate
  access control" (`docs.logto.io/authorization/role-based-access-control`, read
  2026-11-08).

**Not settled by documentation:** whether a Free tenant can register an API resource
at all (and is merely unquota'd) or is hard-blocked in the console. The dash is
suggestive, not dispositive, and no Logto page found states the Free API-resource
quota as a number. What would settle it: create a free production tenant and attempt
to add an API resource.

**One further distinction, easy to misread.** Logto Cloud also offers **dev tenants**,
which "unlock premium features from paid plans at no cost, with no subscription
needed" and carry 100 API resources. They are explicitly not for production: dev
tenants "delete inactive users after 90 days", and conversion to production is
one-way and irreversible
(`docs.logto.io/logto-cloud/tenant-settings`,
`docs.logto.io/logto-cloud/dev-tenant-data-retention`, read 2026-11-08). A dev tenant
would make a local or staging environment free and full-featured. It is not a
production answer, and a 90-day user-deletion policy under ADR 0001's cascade would be
actively dangerous.

---

## 2. What it does to the foreign-key cascade

**The user record lives outside our Postgres.** On Logto Cloud it lives in Logto's
tenant database in the chosen region. On self-hosted Logto it lives in a Postgres
database we run — which, as item 6 shows, could be a database in our own Neon project,
and that is the most interesting fact in this whole study for the cascade.

Either way, ADRs 0001 and 0002's `on delete cascade` stops being a foreign key to the
identity record and becomes application code, unless self-hosting lets us put Logto's
tables back in the same database. Even then they are a *separate database* within the
project, not a separate schema in the same database (see item 6), so a cross-database
foreign key is still not available. Postgres has no cross-database foreign keys.

### Keeping a local user row in step

**Webhooks exist and cover the event we need.** `User.Deleted` is a documented data
mutation hook, and it "fires when a user account is deleted, including via
`DELETE /users/:userId` in the Management API"
(`docs.logto.io/developers/webhooks/webhooks-events`, read 2026-11-08). The full
user-relevant set: `User.Created`, `User.Deleted`, `User.Data.Updated`,
`User.SuspensionStatus.Updated`. Interaction hooks add `PostRegister`, `PostSignIn`,
`PostResetPassword`.

**Signature verification is documented and conventional.** The signature arrives in
the **`logto-signature-sha-256`** header, computed as an "HMAC hex digest" — HMAC-SHA256,
hex output — from the webhook's signing key and the request body. Logto specifically
instructs: "Use the raw body of the webhook request for signature generation" rather
than the parsed body (`docs.logto.io/developers/webhooks/secure-webhooks`, read
2026-11-08).

**Delivery guarantees are the gap, and it is a real one.** Logto documents that
delivery "happens outside the authentication request and cannot change the outcome of
the current flow", and that the endpoint "should return a 2xx response as quickly as
possible", recommending you queue events and process them asynchronously
(`docs.logto.io/developers/webhooks`, read 2026-11-08). But **no page found states a
retry policy, a timeout, an at-least-once guarantee, ordering, deduplication, or an
event id for replay protection.** This matters for item 2 specifically: an
account-deletion cascade driven by an unacknowledged, unretried webhook is a
correctness hazard, not a latency one — a dropped `User.Deleted` leaves orphaned rows
that the foreign key was there to prevent.

What would settle it: the payload headers on a real delivery (whether an event id is
present at all), plus Logto's behaviour against a deliberately failing endpoint. The
docs page that would have covered this (`/developers/webhooks/webhook-request`)
returned 404 on 2026-11-08.

**The free plan allows 1 webhook**, which is exactly enough for one endpoint receiving
all subscribed events, and no more (`logto.io/pricing`, read 2026-11-08).

### Can deletion originate in our own API?

**Yes — and this is Logto's strongest answer on item 2.** The Management API exposes
`DELETE /users/:userId`, and the webhooks page confirms `User.Deleted` fires for
exactly that call. So the ordering our cascade wants is available: our API deletes its
own rows in a local transaction, then calls Logto to delete the identity, and treats
the inbound webhook as idempotent reconciliation rather than as the trigger. That
inverts the dependency and removes the dropped-webhook hazard from the primary path.

Authentication to the Management API is `client_credentials` from a machine-to-machine
app, HTTP Basic with base64 `{App ID}:{App Secret}`, `scope=all`, and a `resource`
indicator of `https://[tenant-id].logto.app/api` on Cloud or
`https://default.logto.app/api` on OSS. The M2M app needs the built-in "Logto
Management API access" role, which new tenants get pre-configured
(`docs.logto.io/integrate-logto/interact-with-management-api`, read 2026-11-08).
The free plan includes 1 M2M app and, per the September 2025 pricing update, one M2M
role outside the quota — so **deletion-from-our-side works on the free plan.**

Rate limit to be aware of: **200 requests per 10 seconds per tenant**, token-bucket,
roughly 20 RPS sustained (`docs.logto.io/logto-cloud/system-limit`, read 2026-11-08).
Irrelevant at this project's scale; relevant to any bulk migration script.

**JIT provisioning.** Not needed as a separate mechanism. The API already receives a
verified `sub` on every request, so the ordinary pattern — upsert the local user row on
first authenticated request — is available without Logto documenting anything special.

---

## 3. Client SDK maturity

**First-party SvelteKit SDK, actively maintained — but it is the wrong shape for an
SPA, and that distinction is the finding.**

The published facts, from the npm registry on 2026-11-08 (the registry is the primary
source here; `npmjs.com`'s HTML returned 403):

| Package | Latest | Published | Module type | Notable |
|---|---|---|---|---|
| `@logto/sveltekit` | **1.1.1** | **2026-10-26** | ESM (`"type": "module"`) | peer `@sveltejs/kit": "^2.52.2 \|\| ^3.0.0"`; `engines.node >=22.0.0`; ships `lib/index.d.ts` |
| `@logto/browser` | 3.1.2 | 2026-10-26 | ESM | the vanilla SPA SDK |
| `@logto/node` | 4.0.2 | 2026-10-26 | ESM | `engines.node >=22.0.0`; `@logto/sveltekit` depends on `^4.0.2` |

All three were published the same day, 13 days before this research — the SDK line is
alive, not abandoned. **A correction worth recording:** a web search surfaced
`@logto/sveltekit` as "version 0.3.21" and the listing as "506 days old". That is
stale search-index data; the registry says 1.1.1 on 2026-10-26. Primary source wins.

**Node 26 server side: clear.** `engines.node >= 22.0.0` admits Node 26, the SDKs are
ESM, and TypeScript types ship. For the OSS server itself, Logto's own prerequisites
name Node `^26.0.0` (see item 6) — the same major this project is already on.

**Svelte 5: the gap is in the docs, not obviously in the code.** The SvelteKit
quick-start says "The following demonstration is built on SvelteKit 2.0.0", and its
examples use `export let data;` with a JSDoc `@type` annotation — **Svelte 4 syntax**,
not runes (`docs.logto.io/quick-starts/sveltekit`, read 2026-11-08). Neither that page
nor any other page found mentions Svelte 5 or runes. But the package's own peer range,
`^2.52.2 || ^3.0.0`, is a late SvelteKit 2 that requires Svelte 5. So the *code*
supports Svelte 5; the *documentation* has not been refreshed past Svelte 4 idiom.

For this project the docs lag matters less than it looks, because the SDK does its work
in `hooks.server.ts` and `locals`, which runes do not touch. Reading `locals.user` in a
component is a `$props()` rewrite of one line.

**The shape problem is the real one.** The SvelteKit SDK's prerequisites call for "A
Logto traditional web application created", and its config requires an **`appSecret`**
— a confidential client. It keeps an encrypted cookie session (`encryptionKey`, env
`LOGTO_COOKIE_ENCRYPTION_KEY`) and exposes `locals.logtoClient.getAccessToken(...)`
and `locals.logtoClient.fetchUserInfo()` server-side. That is a **server-session
architecture**, and it only exists if the client has a server.

Which lands squarely on the client-half decision ADR 0004 deliberately left open:

- **If the client stays a static SPA** (`adapter-static`, `ssr = false`), there is no
  server to hold an app secret or a cookie, so `@logto/sveltekit` is unusable and the
  path is `@logto/browser` 3.1.2 — the vanilla SDK, wired up by hand. That is a real
  SDK with a documented `resources`/`getAccessToken` API, not a toy, but it is not a
  Svelte integration and there is no first-party Svelte-idiomatic wrapper for it. Store
  wrappers would be ours to write.
- **If the client gains a server** (`Client Issues/client-half/issues/13`), the
  first-party SDK applies directly, the app secret and refresh token stay server-side,
  and the `localStorage` exposure from item 1 disappears. It also changes item 1's
  answer: with a server-side session the cross-domain question partly dissolves,
  because the browser talks to its own origin.

So: **a usable Svelte 5 path exists, but which one it is depends on a decision in the
other repo.** Unofficial community packages (`@cntr/sveltekit`, `vocamen/svelte-logto`)
exist and are not assessed — they are not primary sources for a support claim.

---

## 4. Email sign-in and the sender

**Email-and-password and email-OTP: both supported, and neither is a paid add-on.**
Logto's pricing add-on list covers MFA, Organizations, RBAC, Enterprise SSO, SAML,
third-party apps and the advanced security bundle — email sign-in and password
authentication appear in none of them, so they are core
(`logto.io/pricing`, read 2026-11-08). Sign-in identifiers include the "email +
verification code" combination, which Logto's connector docs reference directly when
warning that deleting the email connector "will prevent users from receiving
verification codes via email".

**Resend as the sender: yes, by two mechanisms, and the second is the one that
matters.**

**Mechanism A — SMTP connector.** Logto's SMTP connector is explicitly provider-neutral:
"SMTP is a transmission protocol that is not exclusive to some specific email service
providers but can work with all providers". Config fields are `host`, `port`,
`fromEmail`, auth `user`/`pass` (optional `type: 'login'`), and `templates`; advanced
options defer to Nodemailer, so OAuth2 auth is available
(`docs.logto.io/integrations/smtp`, read 2026-11-08). Resend offers SMTP, so this
works. Templates take `subject`, `content`, `contentType` (`'text/plain'` or
`'text/html'`) and a `usageType` of `'Register' | 'SignIn' | 'ForgotPassword' |
'Generic'`.

**The link question — this is where Logto differs from Neon, and in our favour.**
The SMTP connector itself sends **codes, not links**: "Add `{{code}}` as a placeholder
in templates' content to show random verification code in sending emails". `{{code}}`
is the only documented placeholder. So on the built-in connector path, Logto has the
same shape of limitation ticket 17 found in Neon's shared sender.

**But Logto documents a first-class way out, which Neon did not.** Magic links are
supported as **one-time tokens**, and the division of labour is exactly the
"send-the-mail-yourself" mechanism the rubric asks about:

- Our API calls **`POST /api/one-time-tokens`** on the Management API with an `email`,
  an optional `expiresIn` (seconds, **default 10 minutes**) and optional `context`.
- **Logto does not send the email. We do.** Logto's wording: developers "can use the
  one-time token to compose a magic link, and send it to the end user's email
  address", and you "can customize the template in your own email delivery service".
- The link points at a landing page in our client and must carry at least the token
  and the user's email as parameters.
- The landing page consumes it through the ordinary SDK sign-in call:

```js
signIn({
  redirectUri,
  extraParams: {
    'one_time_token': oneTimeToken,
    'login_hint': email,
  },
});
```

(`docs.logto.io/end-user-flows/one-time-token`, read 2026-11-08.)

So **Resend sends verification links, rendered by our own code with our own
templates, using Resend's API rather than its SMTP** — which is the better of the two
integrations and needs no connector at all. Both sign-in/sign-up and password-reset
links are supported. Two documented constraints: magic links require email as the
identifier (phone or username is not supported), and "the magic link authentication
flow does not support assigning roles to users".

**On the free tier: yes.** One-time tokens are a Management API call, and the free plan
has the M2M app and the out-of-quota Management API role to make it. Nothing in the
magic-link path needs an API resource, MFA or Organizations. This is the one rubric
item where Logto's free tier is unambiguously sufficient.

Not settled by documentation: whether Logto rate-limits `POST /api/one-time-tokens`
separately from the 200-per-10-seconds tenant limit.

---

## 5. Free tier and the cliff

**Logto Cloud Free — $0/mo, no credit card** (`logto.io/pricing`, read 2026-11-08):

| | Free | Pro |
|---|---|---|
| MAU | **Up to 50K** | Unlimited |
| Tokens | 50K | 50K included, then $0.08 per 100 |
| Total applications | 3 | Unlimited |
| **API resources** | **`-` (none)** | **3 included, $4 each extra** |
| Machine-to-machine apps | 1 | 1 included, $8 each extra |
| Webhooks | 1 | 10 |
| Custom domains | 1 | 1 included, $48 for up to 10 |
| Tenant members | 1 (admin only) | 1 included, $8 each extra |
| Audit log retention | 3 days | 14 days |
| MFA | `-` | $48 add-on |
| Organizations | `-` | $48 add-on |
| RBAC | `-` | $32 add-on |
| Enterprise SSO | `-` | $48 per connector |

**What triggers the first charge — and the answer is unusual.** For every other
candidate in this set the trigger is growth. For Logto it is **the topology itself**.
The 50K MAU headline is extraordinarily generous and this project will never approach
it; the 50K token allowance is likewise ample, since tokens are counted per access
token issued (sign-in, RBAC/organization authorization, M2M authorization, token
exchange, refresh). Neither is the cliff.

The cliff is the **zero API-resource quota**, and the project is already over it at one
user, because item 1's decisive topology needs an API resource to get a verifiable
JWT. Unless the opaque-token-plus-introspection workaround in item 1 is accepted, the
first charge is triggered on the first day of correct operation.

**Price of falling off it: $24/mo**, Pro's base — "Each Logto tenant starts at $24 +
add-ons" (`logto.io/pricing`, read 2026-11-08). Pro's included 3 API resources and 10
webhooks cover this project with room to spare, and none of the paid add-ons are
needed: MFA is not a requirement, Organizations is not (single-user planning app),
RBAC is not, Enterprise SSO is not, and social sign-in is out of scope by the parent
map. So the realistic Logto Cloud bill is **$24/mo flat**, not $24 plus a stack of
add-ons.

### A vendor-page conflict, recorded rather than resolved

Per the rubric's instruction, both sides with dates:

- **`logto.io/pricing`, read 2026-11-08** — Pro is **$24/mo**: "Each Logto tenant
  starts at $24 + add-ons". The docs billing page agrees, giving "$24 (base price)"
  (`docs.logto.io/logto-cloud/billing-and-pricing`, read 2026-11-08).
- **`blog.logto.io/logto-pricing-v2`, published 2023-12-26** (effective 2023-12-27) —
  "You only pay **$16/month** for unlimited MAU usage."

These are reconcilable as a price rise between 2023 and now rather than a genuine
contradiction, and the two *current* surfaces agree with each other at $24. Unlike
Neon's conflict, this one does not touch a capability claim. Recorded because the
rubric asked, and flagged as low-stakes: **$24 is the figure to plan on.**

**Not settled by documentation:** what actually happens when a Free tenant exceeds a
quota — a hard block, a soft degradation, or an automatic charge. The billing docs say
only that exceeding the Free quota is a reason to "consider upgrading"
(`docs.logto.io/logto-cloud/billing-and-pricing`, read 2026-11-08). No page found
states the enforcement behaviour. What would settle it: Logto support, or observation
on a provisioned tenant.

### Self-hosted pricing, for completeness

`logto.io/self-hosted-plans` (read 2026-11-08; the page carries no date) lists **OSS
Community: free, "Free forever, no license required"**; **Self-hosted Pro $249/mo**
($199/mo annual, labelled "Early access"); Enterprise custom. What Pro buys is
**support and governance, not the protocol**: email support within 3 business days,
named contacts, upgrade guidance, console collaborator invitation, mandatory
tenant-wide MFA policy, unlimited SAML apps (OSS gets 3), an LTS release channel, and
resource quotas. The page states that paid features are unlocked by pasting a signed
licence file into the Console, verified locally, and that **if the instance cannot
reach the licensing service for 30 days, paid features pause "until the next
successful refresh" while "the deployment keeps running on Logto OSS"**. It also says
no identity data leaves your infrastructure on any plan.

**For this project, $249/mo is irrelevant** — none of what it adds is needed, and the
free OSS tier is the one in scope.

---

## 6. The exit path — the item this candidate exists for

**Verdict: the escape hatch is real, and it is the most credible of any candidate that
holds users outside our Postgres. It is also, for this project, less an exit than the
entrance — because it is the only $0 path to the decisive topology.**

Three things have to be true for a two-way door, and two of them are unambiguously
true.

### Licence: plain MPL-2.0, with no rider

Verified against the repository's own `LICENSE` file, not a description of it: 373
lines of the standard **Mozilla Public License Version 2.0**, with the standard
Exhibit A and Exhibit B notices and **no added conditions, no commons-clause, no
BSL-style time bomb and no field-of-use restriction**
(`raw.githubusercontent.com/logto-io/logto/master/LICENSE`, read 2026-11-08). The
README's licensing section says only "MPL-2.0".

MPL-2.0 is file-level copyleft. Running an unmodified Logto beside our own,
separately-licensed API triggers nothing: MPL obligations attach to distributing
modified Covered Software, and we would be distributing nothing. This is a materially
weaker obligation than AGPL, which is the licence that usually makes a self-host
"escape hatch" unusable in practice. **Nothing in the licence constrains this project.**

### Feature equivalence: yes on the protocol, no on governance — and the gap is in our favour

This is the question the ticket weighted most heavily, and the answer is better than
the usual open-core story. The paid self-hosted tiers buy **support, SLAs, LTS
releases and multi-admin governance** (item 5), not authentication capability. Every
mechanism this project's rubric depends on is in the free OSS edition: OIDC with PKCE,
API resources and JWT access tokens, the Management API, webhooks with HMAC
signatures, one-time tokens for magic links, the SMTP connector, signing-key rotation.

Crucially, **the quota that breaks item 1 on Logto Cloud free does not exist in OSS at
all.** The 0-API-resources limit is a Cloud *billing* quota; `docs.logto.io`'s system
limits page is explicitly scoped to Logto Cloud tenants. Self-hosted Logto registers
as many API resources as we want, for free. So self-hosting does not merely preserve
the topology — **it is the only free way to have it.**

Two documented divergences, both small and both running the *other* way, OSS being the
more capable:

- **Custom user IDs on import work only on self-hosted. "Logto Cloud rejects them with
  a 501 error"** (`docs.logto.io/user-management/user-migration`, read 2026-11-08).
  Directly relevant to items 2 and 6: preserving our own user ids across a migration
  is possible only on OSS.
- **Signing-key rotation grace period**: Cloud imposes a fixed 4-hour grace period
  before a rotated key signs; OSS defaults to 0 seconds and is tunable via
  `PRIVATE_KEY_ROTATION_GRACE_PERIOD` (`docs.logto.io/developers/signing-keys`, read
  2026-11-08).

Cloud-only in substance: the managed infrastructure, the four data regions — **Europe
(Netherlands), West US (Arizona), Australia East, Japan East**, chosen at tenant
creation and "cannot be changed after the tenant is created"
(`docs.logto.io/logto-cloud/tenant-settings`, read 2026-11-08) — and the raisable soft
quotas. Note West US (Arizona) is the nearest region to ADR 0004's `us-west1`
(Oregon): same coast, not the same metro that Neon's `aws-us-west-2` shares with it.

### What running it beside the Cloud Run API would actually take

Here the news turns. The licence and the feature set are clean; **the deployment shape
fights Cloud Run on three specific points.**

**Prerequisites** (`docs.logto.io/logto-oss/get-started-with-oss`, read 2026-11-08):

- **PostgreSQL `^14.0`.** Logto's exact words: higher versions "usually work but are
  not guaranteed." Neon runs Postgres 17 — in the "usually works, not guaranteed"
  band. A supported-version statement is not available for our actual database.
- **Node.js `^26.0.0`** for the npm-init install route. Pleasingly, **the same major
  this project already targets.** The Docker routes do not mention Node.
- **No Redis required.** Redis 6.0 is *optional*, via `REDIS_URL`, for a central cache
  that "holds only public, well-known data" and whose practical benefit is applying
  OIDC config changes without a restart — without it, "restart the service instance
  after changing `logto-config`"
  (`docs.logto.io/docs/recipes/enable-central-cache/`,
  `docs.logto.io/sessions/session-configs`, read 2026-11-08). Good news for a $0
  topology: no Memorystore, no Upstash.
- **Official image: `ghcr.io/logto-io/logto:latest`**, with Docker Compose and
  Kubernetes examples given
  (`docs.logto.io/logto-oss/deployment-and-configuration`, read 2026-11-08).

**Problem 1 — two ports, and Cloud Run serves one.** Logto's core listens on `3001`
and the Admin Console on `3002`, and Logto's own reverse-proxy guidance says you "need
to map 3001 and 3002 ports separately". A Cloud Run service exposes exactly one
container port. **There is a documented way out:** `ADMIN_DISABLE_LOCALHOST=1` with
`ADMIN_ENDPOINT` unset "will completely disable the Admin Console"
(`docs.logto.io/concepts/core-service/configuration`, read 2026-11-08). So a
single-port, Cloud-Run-shaped Logto is achievable — at the cost of having **no admin
console on the deployed instance**. Administration would then mean running the console
locally against the production `DB_URL`, or a second Cloud Run service on the same
database serving only the admin port. Workable; not free of ceremony, and pointing a
local admin console at the production database is its own security posture.

**Problem 2 — the recommended footprint is not a scale-to-zero footprint.** Logto's
recommended minimum is **2 vCPU, 8 GiB memory, 256 GiB disk**. Against ADR 0004's free
allowance of 180,000 vCPU-seconds and 360,000 GiB-seconds per month, a single
always-warm instance at that size would exhaust the GiB-seconds allowance in well
under a day. Scale-to-zero makes the arithmetic survivable but puts a **second cold
start of a heavy Node service into the sign-in path** — which ADR 0004 already lists as
an unmeasured risk with only two cold starts in it, not three. The 256 GiB disk figure
is a conventional VM recommendation rather than a container requirement (the data is in
Postgres), so it is the memory and the cold start that bind, not storage.

**Problem 3 — pooled Postgres needs a specific flag.** `DATABASE_STATEMENT_TIMEOUT`
(v1.36.0+) must be set to `DISABLE_TIMEOUT` "for PgBouncer/RDS Proxy". **Neon's pooled
connection string is PgBouncer**, and ADR 0004 commits the API to reaching Neon over
exactly that. So self-hosted Logto against Neon's pooled endpoint requires
`DATABASE_STATEMENT_TIMEOUT=DISABLE_TIMEOUT`; otherwise the default 60,000 ms client
statement timeout applies. Documented, one environment variable, but a real
Logto-plus-Neon-specific gotcha that nothing else in this project would have surfaced.

Also required: `TRUST_PROXY_HEADER=1` behind Cloud Run's HTTPS front end, `ENDPOINT`
set to the service URL (it also sets the OIDC issuer identifier, so changing it later
changes `iss` and invalidates issued tokens), and `SECRET_VAULT_KEK` if the Secret
Vault is used. Migrations are **not** run automatically on boot: Logto recommends
initialising with its CLI and runs schema alteration as a separate step, noting "the
database alteration need to run in a single instance". On Cloud Run that means
migrations are a deploy-time job, not a container entrypoint — a genuinely good fit
with ADR 0004's Cloud Build pipeline, but one more piece to build.

### Can it share the existing Neon project? Yes — and that is the best news here

**Logto needs a Postgres database, and Neon's free plan gives 100 projects, 10 branches
each, with multiple databases per branch. So Logto's database can live in the existing
Neon project at no additional cost.** Logto's own position: "We recommend using a new
empty database which is dedicated for Logto, while it's not a hard requirement"
(`docs.logto.io/logto-oss/get-started-with-oss`, read 2026-11-08). A separate database
inside the same Neon project satisfies the recommendation *and* keeps one vendor, one
bill, one region and one connection story.

Two caveats worth stating plainly:

- **It does not restore the foreign key.** A separate database in the same project is
  still a separate database, and Postgres has no cross-database foreign keys. Item 2's
  cascade remains application code. Logto's docs say a new empty database is
  *recommended* but not required, and are silent on whether Logto can be confined to a
  non-`public` schema of an existing database — **the one configuration that would
  restore a true `on delete cascade`.** `DB_URL` is a plain DSN with no documented
  schema or `search_path` option, and Logto's migrations are not documented as
  schema-parameterised, so the honest answer is **not settled by documentation, and
  probably not.** What would settle it: inspecting the migration SQL in
  `logto-io/logto` for schema qualification, or attempting an install against a DSN
  with a non-default `search_path`. This is the single highest-value follow-up in this
  study, because a positive answer would make Logto the only non-Neon candidate that
  keeps ADR 0001's cascade a real foreign key.
- **It re-couples what ADR 0004 decoupled**, mildly: Logto's compute would then share
  the Neon project's 100 CU-hours/month and 1 GB storage with the application data.
  Identity tables are small and Logto's query load at this scale is trivial, so the
  storage is a non-issue; the CU-hours are shared, which is the same *shape* of
  coupling ADR 0003 rejected in Supabase, but within one deliberately-chosen vendor
  and one application rather than across two unrelated projects. Not the same
  objection.

### User export, including password hashes

**Export is possible and hashes come with it, which is the test of a real exit.**
`GET /api/users/{userId}` accepts **`includePasswordHash`**: "If it's provided with a
truthy value (`true`, `1`, `yes`), the response will include the `passwordDigest` and
`passwordAlgorithm` fields." They are "omitted by default for security reasons" and
"always omitted when the request carries the `logto-read-only-access: true` header"
(`openapi.logto.io/operation/operation-getuser`, read 2026-11-08).
`passwordAlgorithm` is one of `Argon2i`, `Argon2id`, `Argon2d`, `SHA1`, `SHA256`,
`MD5`, `Bcrypt`, `Legacy`, or `null`.

Logto's default is **Argon2** (node-argon2), which is a portable, standard hash that any
successor system can verify. So an exit does not force a password reset on users — the
usual hidden cost of leaving an identity provider.

**Not settled by documentation:** the openapi page says nothing about whether
`includePasswordHash` is honoured on Logto Cloud or restricted to self-hosted. Given
that custom user IDs *are* Cloud-restricted with a 501, the possibility of a similar
restriction here is live and would materially change the Cloud exit story. What would
settle it: one authenticated call against a provisioned Cloud tenant. **This is the
second-highest-value follow-up.**

Inbound migration is symmetric and well documented: `POST` to create-user per record
with `passwordDigest` and `passwordAlgorithm` (digest capped at 256 characters),
accepting Bcrypt/MD5/SHA1/SHA256 for migration and silently rehashing to Argon2 on
first successful sign-in; a `Legacy` algorithm takes a JSON array describing the hash
function for exotic formats; and a just-in-time "Post first-factor verification"
Action can verify against an old system on first sign-in where hashes cannot be moved
(`docs.logto.io/user-management/user-migration`, read 2026-11-08). Bulk work is
one-user-at-a-time against the 200-per-10-seconds rate limit.

### What migrating away later actually costs

- **Protocol lock-in: minimal.** Plain OIDC with PKCE, discovery, JWKS, standard
  claims. Replacing Logto with another OIDC provider is largely a change of issuer,
  client id and JWKS URI.
- **Logto-specific surface we would have to rewrite:** the one-time-token magic-link
  call (item 4), the webhook consumer including the `logto-signature-sha-256`
  verification (item 2), the Management API client, and — if the client-half decision
  lands on a server — `@logto/sveltekit`'s cookie session.
- **User ids are the sharp edge.** Logto's `sub` becomes a foreign-key value throughout
  ADRs 0001 and 0002. Moving to a provider that will not accept our existing ids
  rewrites every referencing row. Logto accepts custom ids *inbound* on self-hosted
  only, which helps us arrive but says nothing about the next provider.
- **Cloud → self-hosted is the cheap move**, and it is the one that matters for the
  two-way-door argument: same software, same API surface, same token shapes, and the
  OSS side is strictly more permissive on quotas. It is a redeploy and a data
  migration, not a reintegration. Logto states the switch is possible in either
  direction.

---

## 7. GCP interaction

**Logto Cloud touches nothing in GCP, and that is the whole answer for the managed
path.** It is SaaS over HTTPS. No GCP project, no service account, no API enablement,
no VPC, and — decisively for the concern that drove ADR 0003 and keeps ticket 18 open —
**no per-billing-account allowance is consumed.** There is no coupling of the kind ADR
0003 rejected in Supabase's org-wide quotas or ADR 0004 accepted at smaller stakes in
Secret Manager. Even Logto's Private Cloud offering is a dedicated **Azure**
deployment, so no GCP path exists even at the top of the range.

The GCP interaction is **small and entirely of ADR 0004's existing kind**:

- **Secret Manager versions.** Logto Cloud needs the M2M app secret stored (items 2
  and 4 both require Management API access), plus the webhook signing key (item 2) —
  so roughly **2 of the 6 free active secret versions per billing account**, with
  automatic replication, versions destroyed rather than disabled. Within budget but
  not negligible against six.
- **Egress.** Introspection (if the free-tier workaround from item 1 is used), webhook
  responses, Management API calls and one-time-token calls are all small JSON over the
  public internet, drawing on Cloud Run's 1 GB/month North American egress allowance.
  The West US (Arizona) region is same-coast with `us-west1` but not same-metro, so
  latency is tens of milliseconds rather than the single-digit hop ADR 0004 describes
  for Neon.
- **Inbound webhooks need a publicly reachable endpoint.** Cloud Run provides one by
  default; it means the service cannot be made fully private, and the
  `logto-signature-sha-256` HMAC check becomes the only guard on that route.

**Self-hosting changes this materially**, and all of it is new GCP surface ADR 0004
does not currently account for: a second Cloud Run service, a second Artifact Registry
image against the 0.5 GiB-month free allowance the map already flags as tight, a
second service account, more Secret Manager versions (`DB_URL`,
`SECRET_VAULT_KEK` if used), and the vCPU-second and GiB-second consumption from
item 6's footprint problem. All of it is the same *shape* of coupling ADR 0004 already
accepted — per-billing-account allowances — but it roughly doubles the draw on them,
and the Secret Manager six-version budget is the one with the least headroom.

---

## What is not settled by documentation

Collected for ticket 27, in descending order of how much it would move the decision:

1. **Can Logto be confined to a non-`public` schema of an existing database?** A yes
   would restore ADR 0001's `on delete cascade` as a genuine foreign key and make
   Logto uniquely strong among the five candidates that hold users outside our
   Postgres. `DB_URL` has no documented schema option; probably no. Settled by reading
   the migration SQL for schema qualification, or by attempting an install against a
   DSN with a non-default `search_path`.
2. **Is `includePasswordHash` honoured on Logto Cloud, or self-hosted only?** Custom
   user ids are Cloud-restricted with a 501, so a parallel restriction is plausible. A
   no would gut the Cloud exit story. Settled by one authenticated call on a
   provisioned tenant.
3. **Can a Free production tenant register an API resource at all?** The pricing table
   shows a dash, not a zero. If a Free tenant can register one unquota'd resource, item
   1 and item 5 both change completely and the day-one cliff disappears. Settled by
   creating a free tenant and trying.
4. **Webhook delivery guarantees** — retries, timeout, event id, ordering,
   deduplication. Item 2's correctness depends on it and no page found states any of
   it; the docs page that would cover it 404s. Settled by observing a real delivery's
   headers and Logto's behaviour against a deliberately failing endpoint.
5. **What enforcement looks like when a Free quota is exceeded** — hard block, soft
   degradation, or automatic charge. Settled by Logto support or by observation.
6. **Where `@logto/browser` stores the refresh token**, and whether `/oidc/token`
   honours the per-application CORS origin list. Both settled by one provisioned tenant
   and a browser devtools session; the storage question is also settled by reading
   `@logto/browser` 3.1.2's source.
7. **The actual `alg` on a default tenant's JWTs** — EC per the signing-keys page,
   `RS256` in a validation example. Settled by fetching the JWKS.

## Sources

All read 2026-11-08.

**Logto docs** — `docs.logto.io`: `/authorization/api-resources`,
`/authorization/validate-access-tokens`, `/authorization/role-based-access-control`,
`/concepts/opaque-token`, `/concepts/core-service/configuration`,
`/developers/signing-keys`, `/developers/webhooks`,
`/developers/webhooks/webhooks-events`, `/developers/webhooks/secure-webhooks`,
`/developers/sdk-conventions/platform-sdk-convention`,
`/docs/references/resources/`, `/docs/recipes/enable-central-cache/`,
`/end-user-flows/one-time-token`, `/integrate-logto/application-data-structure`,
`/integrate-logto/interact-with-management-api`, `/integrations/smtp`,
`/logto-cloud/billing-and-pricing`, `/logto-cloud/system-limit`,
`/logto-cloud/tenant-settings`, `/logto-cloud/dev-tenant-data-retention`,
`/logto-oss/get-started-with-oss`, `/logto-oss/deployment-and-configuration`,
`/quick-starts/sveltekit`, `/quick-starts/vanilla-js`, `/sessions/session-configs`,
`/user-management/user-migration`.

**Logto site** — `logto.io/pricing`, `logto.io/self-hosted-plans`.

**API reference** — `openapi.logto.io/operation/operation-getuser`.

**Repository** — `github.com/logto-io/logto` (README),
`raw.githubusercontent.com/logto-io/logto/master/LICENSE` (MPL-2.0, 373 lines).

**Blog, for the dated pricing conflict** — `blog.logto.io/logto-pricing-v2`
(published 2023-12-26).

**npm registry**, for SDK versions and dependency ranges —
`registry.npmjs.org/@logto/sveltekit` (1.1.1, 2026-10-26),
`registry.npmjs.org/@logto/browser` (3.1.2, 2026-10-26),
`registry.npmjs.org/@logto/node` (4.0.2, 2026-10-26).

**Pages that returned 404 on 2026-11-08**, noted because they are the ones that would
have closed gaps above: `/logto-oss/overview`, `/introduction/compare-cloud-and-oss`,
`/logto-oss/configuration`, `/logto-oss/deployment`,
`/developers/webhooks/webhook-request`.
