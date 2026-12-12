# GCP Identity Platform / Firebase Authentication — findings

Research for [[Server Issues/server-half/issues/22-research-gcp-identity-platform]].
Consumed by [[Server Issues/server-half/issues/27-identity-provider-decision]].

**Researched:** 2026-11-08. **Sources:** Google Cloud's and Firebase's own
current documentation and pricing pages, the npm registry for package versions,
and two measurements taken here (a CORS preflight against Google's auth
endpoints, and a tree-shaken bundle of `firebase/auth`). Both measurements are
labelled as such.

**Facts and citations, not a recommendation.** Sections marked **GAP** are
places the vendor's documentation does not answer the question; they are
recorded as gaps rather than guessed at. Sections marked **CONFLICT** are places
two of Google's own pages disagree, or one page is internally ambiguous; both
readings are recorded with the date fetched, per the ticket's instruction.

**Topology this is about:** a Svelte 5 SPA on registrable domain A, a Node API
container on Cloud Run on domain B, Postgres on Neon. With Identity Platform
there is a *third* party in the browser — Google's own API hosts
(`identitytoolkit.googleapis.com`, `securetoken.googleapis.com`) — which the
SPA calls directly. The API never participates in sign-in.

---

## 0. A note on Google's doc domains, and on dates

Google moved its Cloud documentation to `docs.cloud.google.com` during 2026;
`cloud.google.com/<product>/docs/...` now 301-redirects there. Pricing pages
did **not** move and still 301-redirect *back* to `cloud.google.com`. URLs below
are given as they resolved on 2026-11-08.

**Almost none of these pages carry a published "last updated" date.** The
Firebase docs carry none; the Cloud docs carry none in the fetched text. Where
the ticket asks that every page be dated, the honest answer is that the only
date available is the date of the fetch (2026-11-08) and, for packages, the npm
publish timestamp. Currency is therefore asserted only for the npm versions in
§3, which are dated, and for the two measurements.

One name worth fixing early, because the pricing pages depend on it:
**"Identity Platform" and "Firebase Authentication with Identity Platform" are
the same product under two consoles.** Legacy Firebase Authentication is the
un-upgraded product. Blocking functions, SAML/OIDC and multi-tenancy are the
features gated on the upgrade
([Blocking functions](https://docs.cloud.google.com/identity-platform/docs/blocking-functions):
"Blocking functions are only available for use with Identity Platform").

---

## 1. Separate frontend and backend domains — DECISIVE ITEM

**Supported, documented, and not a roadmap item.** The mechanism is a bearer ID
token; there is no cookie in the design at all, and therefore no cookie-domain
question to answer.

### The mechanism

- **Token format and algorithm.** The ID token is a JWT signed **RS256**. The
  `kid` header must match a key published at
  `https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com`;
  `aud` must be the project id, `iss` must be
  `https://securetoken.google.com/<projectId>`, and `sub` is the user's `uid`
  ([Verify ID Tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens),
  fetched 2026-11-08).
- **Lifetime.** "Firebase ID tokens are short lived and last for an hour"
  ([Manage Session Lifetimes](https://firebase.google.com/docs/auth/admin/manage-sessions),
  fetched 2026-11-08).
- **Refresh.** The client SDK does it. `User.getIdToken(forceRefresh?)`
  "[r]eturns the current token if it has not expired or if it will not expire in
  the next five minutes. Otherwise, this will refresh the token and return a new
  one"
  ([`User` reference](https://firebase.google.com/docs/reference/js/auth.user),
  fetched 2026-11-08). The refresh token itself is long-lived: it expires "only
  when one of the following occurs: The user is deleted / The user is disabled /
  A major account change is detected for the user" (Manage Session Lifetimes).
  The same page tells you to prefer `getIdToken()` over touching
  `User.refreshToken` directly.
- **Transport to our API.** Verify ID Tokens says only to send the token to
  your backend "via HTTPS". **GAP:** no Google page states the
  `Authorization: Bearer` convention for a cross-domain SPA → API call; it is
  left to the application. Nothing forbids it, and nothing in the token
  verification path looks at the caller's origin.
- **Verification in a Node API.** Either `getAuth().verifyIdToken(idToken)` from
  the Admin SDK, or manual verification against the X.509 certs above, honouring
  the `Cache-Control: max-age` of that response for key rotation. Verify ID
  Tokens explicitly blesses the manual path "[i]f your backend is in a language
  not supported by the Firebase Admin SDK". On Cloud Run the Admin SDK path is
  the cheap one — see §7.

### Why the cookie-domain question does not arise

- **The session is deliberately single-origin, and that is fine here.**
  "Firebase Auth web sessions are single host origin and will be persisted for a
  single domain only"
  ([Authentication State Persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence),
  fetched 2026-11-08). The session lives in the SPA's own origin; only the
  *token* crosses to the API. This is the opposite of the Neon Managed Better
  Auth problem, where the session itself was the thing that had to cross.
- **Google's auth endpoints are CORS-open to arbitrary origins.**
  **Measured here, 2026-11-08**, not quoted from a doc: a preflight

  ```
  OPTIONS https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=TEST
  Origin: https://app.example.com
  Access-Control-Request-Method: POST
  ```

  returns `HTTP/2 200` with `access-control-allow-origin: https://app.example.com`,
  `access-control-allow-methods: DELETE,GET,HEAD,OPTIONS,PATCH,POST,PUT`,
  `access-control-max-age: 3600`. The same holds for
  `https://securetoken.googleapis.com/v1/token`. So sign-in and token refresh
  work from any origin without proxying through our API.
- **The authorized-domains and third-party-cookie machinery is an OAuth-redirect
  concern, and social sign-in is out of scope for this decision.** The
  `authDomain` helper domain "hosts the sign-in helper code that redirects to
  the Identity Provider" and works through "a cross-origin iframe", which
  "doesn't work with browsers that block third-party storage access" — required
  reading for `signInWithRedirect()`/`signInWithPopup()` on Chrome M115+,
  Firefox 109+, Safari 16.1+
  ([Best practices for `signInWithRedirect`](https://firebase.google.com/docs/auth/web/redirect-best-practices),
  fetched 2026-11-08). **GAP:** that page "does not say whether the
  authorized-domains list or helper domain matters when redirect or popup flows
  are not used", and the Identity Platform
  [email/password sign-in guide](https://docs.cloud.google.com/identity-platform/docs/sign-in-user-email)
  never mentions authorized domains at all. For an email/password-only app the
  documented answer is absent rather than negative. What would settle it:
  standing up a project and signing in from a domain that is *not* on the
  authorized list. Note that authorized domains demonstrably *do* matter for
  one thing we will use — the `continue_uri` of email action links (§4).
- **A cookie path exists and we do not need it.**
  `createSessionCookie` trades an ID token for a cookie with "custom expiration
  times ranging from 5 minutes to 2 weeks" and gives "[f]lexibility to enforce
  cookie policies … domain, path, secure, `httpOnly`"
  ([Manage Session Cookies](https://firebase.google.com/docs/auth/admin/manage-cookies),
  fetched 2026-11-08). It is for "traditional websites that rely on session
  cookies" and brings CSRF obligations ("CSRF protection should be taken into
  account"). **GAP:** that page states no shared-domain requirement either way.
  Irrelevant to us: the bearer path is the first-class one.

**Verdict on item 1: pass, on the strength of the token design rather than on a
sentence that names the topology.** No page says "SPA on domain A, API on domain
B" in those words — that is the one soft spot — but every component of the
mechanism is documented and none of them has a domain assumption, and the
cross-origin reachability of the sign-in endpoints is measurable.

---

## 2. What it does to the foreign-key cascade

**The user record lives in Google**, in the Identity Platform user store, keyed
by `uid` (the token's `sub`). Postgres gets whatever we put there. ADR 0001 and
ADR 0002 make the user row a foreign-key target with `on delete cascade`, so the
question is what keeps that row in step.

### Is there a subscribable deletion event at all? Yes — two, and both have teeth

**(a) A Cloud Functions trigger, in Preview.** There is a real deletion event:

- `onUserCreated` and `onUserDeleted`, imported from
  `firebase-functions/identity`, 2nd-gen Cloud Functions
  ([Authentication triggers](https://firebase.google.com/docs/functions/auth-events),
  fetched 2026-11-08).
- **Delivery:** 2nd-gen delivery is "at-least-once via Eventarc", so handlers
  must be idempotent. That is the delivery guarantee, and it is a good one.
- **Status: "The triggers described in this guide are in a Preview release… A
  preview release is not subject to any SLA or deprecation policy."** For a
  mechanism whose job is to prevent orphaned foreign keys, that is the single
  most important sentence in this section.
- **The landmine:** "deleting several users at once using the Admin SDK, for
  example `deleteUsers([uid1, uid2])`… does not fire user deletion events" —
  stated on the triggers page and again on
  [Manage Users](https://firebase.google.com/docs/auth/admin/manage-users)
  ("This is because batch delete does not trigger a user deletion event on each
  user"). Any bulk cleanup silently skips the cascade.
- **GAP:** both pages are Firebase-side. Whether these triggers can be
  registered against a GCP-console-only Identity Platform project that was never
  set up as a Firebase project is not stated anywhere I found. What would settle
  it: enabling Identity Platform in a bare GCP project and trying to deploy an
  `onUserDeleted` function.

**CONFLICT (minor, naming).** The triggers page calls the handler
`onUserDeleted` and says there is no `onDelete`; Manage Users, fetched the same
day, warns that batch delete "will not trigger `onDelete()` event handlers for
Cloud Functions for Firebase" — the 1st-gen name. Same hazard, two names, two
Firebase pages, both 2026-11-08. Treat the 2nd-gen page as authoritative for
code and the Manage Users page as authoritative for the hazard.

**(b) Cloud Audit Logs, which are GA.**
`google.cloud.identitytoolkit.v1.AccountManagementService.DeleteAccount` is
audit-logged as a **Data Access** log requiring
`firebaseauth.users.delete - DATA_WRITE`, with the filter
`protoPayload.methodName="google.cloud.identitytoolkit.v1.AccountManagementService.DeleteAccount"`
([Identity Platform audit logging](https://docs.cloud.google.com/identity-platform/docs/audit-logging),
fetched 2026-11-08). A log sink to Pub/Sub is therefore a documented,
non-Preview deletion signal. Two caveats: Data Access logs generally must be
enabled explicitly (the page links "Enable Data Access audit logs" but **GAP:**
"doesn't say whether Data Access logs must be enabled"), and the page "doesn't
mention Pub/Sub or using these logs as an event source" — routing is a generic
Cloud Logging capability, not an Identity Platform feature. Note also that
`SignInWithPassword` and `SendVerificationCode` are explicitly *not* logged, so
this is not a general-purpose event feed.

### Can deletion originate in our own API? Yes, and this is the answer

`getAuth().deleteUser(uid)` and `deleteUsers([...])` are Admin SDK calls our
Cloud Run container can make (Manage Users). So the clean design needs no
webhook and no Preview trigger at all:

> our API owns the delete — it calls `deleteUser(uid)`, then deletes the local
> Postgres row (or the reverse, in one transaction-plus-compensation), and the
> `on delete cascade` fires from our own statement.

That inverts the usual vendor-webhook risk: the cascade is driven by our code,
in our transaction, not by an at-least-once event from a Preview API. The
residual exposure is **deletions that do not originate in our API** — an
operator deleting a user in the Google Cloud console, or an account
auto-disabled — which would leave a Postgres row with no identity behind it.
That is what the audit-log sink, or a periodic `listUsers()` reconciliation
(1000 users/page, Manage Users), is for.

**JIT provisioning on first request** is the natural counterpart and is
unconstrained: the API already verifies every token, so it can upsert the local
row from `sub` on first sight. Nothing in Google's docs is needed to permit
this. `onUserCreated` exists if a push model is preferred, with the same Preview
caveat.

**Signature verification of events:** not applicable in the webhook sense.
Eventarc/Cloud Functions delivery is in-cloud and authenticated by IAM rather
than by an HMAC signature on a public endpoint — one fewer thing to get wrong
than a classic webhook, but it does mean the event consumer wants to be a GCP
resource.

### Quotas worth knowing before designing the delete path

"Account deletion | 10 accounts/second", "Batch account deletion |
1 request/second", "Bulk delete accounts per project | 60 requests/minute"
([Identity Platform quotas](https://docs.cloud.google.com/identity-platform/quotas),
fetched 2026-11-08). Fine for user-initiated deletes; relevant if a migration
ever bulk-deletes.

---

## 3. Client SDK maturity

### Versions (npm registry, fetched 2026-11-08 — these are the dated facts)

| Package | `latest` | Published | Notes |
|---|---|---|---|
| `firebase` (web JS SDK) | **13.2.0** | 2026-11-02 | `next` tag `13.2.0-20261030160918`; has `exports` map; ships per-entry-point types |
| `firebase-admin` | **14.5.0** | 2026-09-23 | `engines.node: ">=22"`; `exports` map; `types: ./lib/index.d.ts` |
| `firebaseui` (legacy) | 6.1.0 | **2023-08-02** | peer `firebase: ^9.1.3 \|\| ^10.0.0` — three majors behind the SDK |
| `@firebase-oss/ui-react` | 7.1.0 | 2026-08-12 | peer `firebase: ^11 \|\| ^12`, `react: ^19` |
| `@firebase-oss/ui-core` | 7.1.0 | 2026-08-12 | peer `firebase: ^11 \|\| ^12` |
| `@invertase/firebaseui-react` | 0.0.11 | 2025-11-11 | pre-0.1 |
| `@invertase/firebaseui-angular` | 0.0.17 | 2025-11-26 | pre-0.1 |

- **Node 26 / ESM / TypeScript: fine.** `firebase-admin` 14.5.0 declares
  `engines.node: ">=22"`, publishes an `exports` map and ships
  `lib/index.d.ts`. Nothing blocks Node 26 on Cloud Run.
- **Svelte 5 / SvelteKit: no first-party support, and none needed for the SDK
  itself.** The web SDK is framework-agnostic — `getAuth()`,
  `onAuthStateChanged()`, `getIdToken()` are plain functions, trivially wrapped
  in a Svelte 5 rune or store. There is no Svelte guide in Firebase's docs and
  no Svelte package anywhere in the FirebaseUI family: `@firebase-oss/ui-svelte`
  and `@invertase/firebaseui-svelte` both return **404 on npm** (checked
  2026-11-08). FirebaseUI exists for "React, Shadcn, and Angular"
  ([FirebaseUI for web](https://firebase.google.com/docs/auth/web/firebaseui),
  fetched 2026-11-08) — and note that even the React one peers on
  `firebase ^11 || ^12` while the SDK is at 13.2.0, and the install commands on
  that page use `@beta` tags. See §"account management" for what that costs us.

### Bundle cost — measured here, 2026-11-08

`firebase` 13.2.0, an entry module importing `firebase/app` plus the twelve
`firebase/auth` symbols a full email-account-management surface needs
(`signInWithEmailAndPassword`, `createUserWithEmailAndPassword`,
`onAuthStateChanged`, `onIdTokenChanged`, `sendEmailVerification`,
`sendPasswordResetEmail`, `updatePassword`, `updateEmail`,
`reauthenticateWithCredential`, `EmailAuthProvider`, `deleteUser`, `signOut`),
bundled with esbuild `--bundle --minify --format=esm --platform=browser`:

- **117,152 bytes minified**
- **34,473 bytes gzipped**

That is the auth slice only; tree-shaking works as advertised (the published
package is ~40 MB unpacked). ~34 KB gzip is a real but unremarkable cost for an
SPA. Not measured: Brotli (not installed here), and whether a production Vite
build differs materially from esbuild's output — it should not, since Vite uses
Rollup over the same ESM entry points.

---

## 4. Email sign-in and the sender

### What sign-in methods exist

Email-and-password: yes, enabled by toggle on the Identity Providers page
([Sign in users with email](https://docs.cloud.google.com/identity-platform/docs/sign-in-user-email)).
Email **link** (passwordless) sign-in: yes — `generateSignInWithEmailLink` and
the `handleCodeInApp` setting
([Email Action Links](https://firebase.google.com/docs/auth/admin/email-action-links)),
with its own daily quota line ("Email link sign-in emails", "Sign-in links").
**Email OTP as a numeric code is not a documented Identity Platform method** —
the passwordless primitive is a *link*, not a code. SMS OTP exists and is billed
per message (§5).

### Can Resend be the sender? Yes, two documented ways

**(a) Custom SMTP relay — a first-class, API-configurable setting.** The
`Config` resource carries `notificationConfig.sendEmail.method` with enum
`DEFAULT` ("Sending email on behalf of developer") and **`CUSTOM_SMTP`**
("Sending email using SMTP configuration provided by developers"), and an
`Smtp` object with `senderEmail`, `host`, `port`, `username`, `password` and
`securityMode` ∈ {`SSL`, `START_TLS`}
([Identity Platform `Config` REST reference](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/Config),
fetched 2026-11-08). Resend offers an SMTP interface, so this is a direct fit —
Google's own send path, our relay, our domain, our deliverability. Template
control comes with it: `EmailTemplate` exposes `senderLocalPart`, `subject`,
`senderDisplayName`, `body`, `bodyFormat` ∈ {`PLAIN_TEXT`, `HTML`} and
`replyTo`, for `resetPasswordTemplate`, `verifyEmailTemplate` and
`changeEmailTemplate`, plus a `callbackUri` ("action url in email template").

**(b) Generate the link, send the mail ourselves.** "If you want to instead use
your own email templates and your own email delivery service… use the Firebase
Admin SDK to programmatically generate the action links" — 
`generateEmailVerificationLink`, `generatePasswordResetLink`,
`generateSignInWithEmailLink` (and `generateVerifyAndChangeEmailLink`, listed in
the API reference though **GAP:** not described in the fetched page text)
([Email Action Links](https://firebase.google.com/docs/auth/admin/email-action-links),
fetched 2026-11-08). This is the maximal-control option: Resend's API rather
than its SMTP port, our own MJML/templates, our own retry and logging.

**Crucially, verification *links* are a first-class product here.** This is the
exact capability ticket 17 found Neon's shared sender could not provide. Both
paths above send real verification links.

### The domain of the link — and a CONFLICT worth reading twice

- The `continue_uri` domain "must be whitelisted in the Firebase Console"
  (Email Action Links). So the SPA's domain goes on the authorized-domains list
  regardless of whether §1's open question about sign-in resolves.
- **CONFLICT on the link domain.**
  [Email Action Links](https://firebase.google.com/docs/auth/admin/email-action-links)
  (fetched 2026-11-08) says of `linkDomain`: "The domain must be configured in
  Firebase Hosting and owned by the project", otherwise "the default domain is
  automatically selected", e.g. `PROJECT_ID.firebaseapp.com`.
  [Use a custom domain for Authentication emails](https://firebase.google.com/docs/auth/email-custom-domain)
  (fetched 2026-11-08) describes customising the domain by adding it per
  template in the console and verifying ownership with "the TXT and CNAME DNS
  records given in the Firebase console", and **"makes no statement that
  Firebase Hosting is required"**. The `Config` reference agrees with the DNS
  reading: `useCustomDomain`, `pendingCustomDomain`, `customDomainState`, and
  "The custom domain will only be used once the domain verification is
  successful… By default, default_domain will be used."
  These are plausibly two different knobs — the `From:` domain (DNS-verified)
  versus the action-link host (`linkDomain`, Hosting-backed) — but no page says
  so, and conflating them is easy. Recorded as a conflict rather than resolved.
  What would settle it: configuring a custom auth-email domain in a real project
  without enabling Firebase Hosting, and reading the resulting link host.
- Practical consequence if the Hosting reading is the right one: emails can come
  **from** our domain via Resend, while the link the user clicks may still be
  hosted on `PROJECT_ID.firebaseapp.com` unless Firebase Hosting is in play —
  and ADR 0004 deliberately puts our deployments on Cloud Run, not Hosting.
  Note that the SPA can still be the *final* destination via `continue_uri`;
  the firebaseapp.com host would be an intermediate hop.
- Also: custom domain, templates and SMTP settings are **not** inherited by
  tenants by default (`Config` reference). Irrelevant unless multi-tenancy is
  used, which nothing here calls for.

### Daily email caps — and the gap that matters if we use Resend

The caps are steep on a project with **no billing instrument** and generous
with one ([Usage and limits](https://firebase.google.com/docs/auth/limits) and
the [quotas page](https://docs.cloud.google.com/identity-platform/quotas), both
fetched 2026-11-08) — "Instrumentless" first, "Billing instrument" second:

| | No billing instrument | With billing instrument |
|---|---|---|
| Address verification emails | 1,000/day | 100,000/day |
| Address change emails | 1,000/day | 10,000/day |
| Password reset emails | **150/day** | 10,000/day |
| Email link sign-in emails | **5/day** | 25,000/day |

"Please add a billing instrument to go beyond 5 email link sign-in emails."
Also: "Abuse protections may be enabled without warning on accounts that
demonstrate suspicious traffic patterns."

**GAP, and a sharp one:** no page states whether these per-day send caps still
apply when `method = CUSTOM_SMTP` — i.e. when Google is relaying through
*our* Resend account rather than sending on our behalf. The link-*generation*
quotas are listed separately and far higher (e.g. "Password reset links |
1500/day | 100,000/day"), which hints that generation and sending are metered
independently, and that option (b) — generate the link, send it with Resend
ourselves — sidesteps the send caps entirely. That is an inference, not a
documented statement. What would settle it: configuring custom SMTP and pushing
past 150 password-reset sends in a day on a project, or a support answer.

---

## 5. Free tier and the cliff

### The pricing table, verbatim

From [Identity Platform pricing](https://cloud.google.com/identity-platform/pricing)
(fetched 2026-11-08; **no published last-updated date**; the page renders its
tables client-side, so this was read from the page's raw HTML):

> "Identity Platform charges per Monthly Active User (MAU) for most sign-in
> methods. Any account that has signed in within a given month is considered an
> active user. Inactive users are stored at no cost. Phone and multi-factor
> authentication users are charged per message sent."

**Tier 1 providers — Email, Phone, Anonymous, Social:**

| MAU band | Price |
|---|---|
| 0 → 50,000 | **$0.00 (Free)** / 1 count, per 1 month / account |
| 50,000 → 100,000 | $0.0055 / 1 count, per 1 month / account |
| 100,000 → 1,000,000 | $0.0046 |
| 1,000,000 → 10,000,000 | $0.0032 |
| 10,000,000 + | $0.0025 |

**Tier 2 providers — OIDC, SAML:**

| MAU band | Price |
|---|---|
| 0 → 50 | $0.00 (Free) / 1 count, per 1 month / **project** |
| 50 + | $0.015 / 1 count, per 1 month / **project** |

Phone/MFA: billed per SMS, per destination country (e.g. United Kingdom $0.04,
United States not quoted in the fetched slice, Indonesia $0.35), and "The first
ten SMS that you send per day are not billed." Anonymous users "are not included
in the count of monthly active users if you've enabled automatic clean-up".

Firebase's own [pricing page](https://firebase.google.com/pricing) (fetched
2026-11-08) agrees: Spark "50K MAUs" included; Blaze "No-cost up to 50K MAUs",
then Google Cloud pricing. SAML/OIDC: "50 MAUs". Consistent — **no conflict
between Identity Platform pricing and the Firebase presentation of it**, and no
evidence of a recent free-tier change. Legacy Firebase Authentication has no
separate pricing table of its own on that page; its MAU rows sit under "With
Identity Platform".

### What exactly triggers the first charge

For this project — email/password, no phone, no SMS, no SAML/OIDC — the first
charge is **the 50,001st monthly active user**, and it costs **$0.0055**. The
50,000-MAU band is not a trial or a credit; it is the first band of a tiered
SKU, so it does not expire. 10 free SMS/day is irrelevant if phone auth is off.
There is no per-request, per-token or per-verification charge anywhere in the
table.

**The practical cliff is not the 50,000 MAU line — it is the
billing-instrument line, and we are already over it.** The real constraint on a
no-billing project is the Spark cap of **"Tier 1 Daily Active Users | 3000 per
day"** plus 150 password-reset emails/day and 5 email-link emails/day (§4).
ADR 0004 already puts the API on Cloud Run under a billing account, so the
project will have a billing instrument and lands on the Blaze column from day
one. Net: **$0 at this project's scale, with the first dollar roughly four
orders of magnitude away.**

### CONFLICT / GAP: is the 50,000 MAU allowance per project or per billing account?

This is the question the ticket flags as sharper here than anywhere else, and
**the documentation does not settle it.** The evidence, all fetched
2026-11-08:

1. **Identity Platform is not in the Google Cloud Free Tier table at all.**
   [Free cloud features](https://docs.cloud.google.com/free/docs/free-cloud-features)
   lists neither Identity Platform nor Firebase Authentication, and says that if
   a product is not listed you should "check the product's pricing page". So the
   50,000 MAUs are **not a Free Tier allowance** in Google's sense — they are the
   zero-priced first band of a tiered SKU. That is a materially different thing
   from the Secret Manager / Cloud Run / Artifact Registry / Cloud Build
   allowances ticket 18 is about.
2. **That same page states the general rule for the things that *are* Free Tier:**
   "monthly usage limits that are calculated per billing account" — which is
   exactly ticket 18's premise, and exactly why Identity Platform's absence from
   the table matters.
3. **The pricing table is internally inconsistent about its own unit.** Tier 1
   is priced "per 1 month / **account**"; Tier 2, three rows later, "per 1
   month / **project**". If "account" meant billing account, Tier 1 and Tier 2
   would aggregate differently for no stated reason. The likelier reading is
   that "account" means *user account* (the thing being counted), in which case
   the unit strings say nothing about aggregation scope at all.
4. **Everything else Google writes about Identity Platform billing is
   project-scoped.** "All tenants are billed as part of their Identity Platform
   project"
   ([Monitoring billing for tenants](https://docs.cloud.google.com/identity-platform/docs/multi-tenancy-billing)).
   Quotas are stated per project throughout ("Queries per project", "Bulk delete
   accounts per project", "Token exchange per project"), and the quotas page's
   only scope statement is the unhelpfully vague "Limitations apply per customer
   and can change without notice."
5. Cutting the other way: Cloud Billing applies **tiered SKU rates per billing
   account**, aggregating usage across that account's projects. If the
   50,000-MAU band behaves like any other tiered SKU band — and nothing says it
   does not — it would be shared across every project on the billing account.

**Honest answer: undetermined from documentation, with the balance of the
vendor's own writing pointing at per-project, and the general mechanics of
tiered SKUs pointing at per-billing-account.** What would settle it: the Cloud
Billing SKU detail for the Identity Platform SKUs (`cloud.google.com/skus`, or
the Cloud Billing Catalog API, which needs a key), or — definitively — a
BigQuery billing export from an account with Identity Platform users in two
projects. The Identity Platform pricing page points at a "Viewing usage" page
for per-project metrics, but that page 404s at both
`/identity-platform/docs/view-usage` and `/identity-platform/docs/monitoring-usage`;
the documented route is Billing → Reports filtered to Identity Platform.

**Why it almost certainly does not matter:** see §7.

---

## 6. The exit path

**Self-hosting: none.** Identity Platform is a managed Google service; no
page documents a self-hosted or open-source deployment. Exit means migration,
not relocation.

**User export, with password hashes: genuinely good — better than most.**
`firebase auth:export ACCOUNT_FILE --format=FILE_FORMAT` (CSV or JSON)
([`auth:import` and `auth:export`](https://firebase.google.com/docs/cli/auth),
fetched 2026-11-08; no page date). JSON keys: `localId`, `email`,
`emailVerified`, `passwordHash`, `salt`, `displayName`, `photoUrl`, `createdAt`,
`lastSignedInAt`, `phoneNumber`, `providerUserInfo`. CSV is 26 columns including
"Password Hash" and "Password Salt".

The caveats are the whole story:

- **Only scrypt hashes come out.** "the `auth:export` command only exports
  passwords hashed using the scrypt algorithm"; others export "with empty
  `passwordHash` and `salt` fields". For users created in Identity Platform this
  is the normal case — but note "passwords are only re-hashed with scrypt when
  an imported user signs in for the first time", so a cohort migrated *in* from
  elsewhere and not yet signed in exports without usable hashes.
- **It is Google's own scrypt variant.** "`SCRYPT` is Firebase Auth internal
  modified version of scrypt." Verifying those hashes in a successor system
  means reimplementing that variant, parameterised by the project's internal
  **signer key, salt separator, rounds and memory cost** — values found in the
  console's Import Users panel, which the docs flag as sensitive ("These values
  are sensitive, so store them with care"). So the hashes are portable, but only
  to a system willing to carry Google's KDF.
- **Permissions.** Exporting "Password Hash and Password Salt… requires the
  caller to have Editor or Owner role". Via the Admin SDK, `listUsers()` returns
  `passwordHash`/`passwordSalt` only to a caller with
  `firebaseauth.configs.getHashConfig`, and "the Firebase Admin SDK service
  account does not have the `firebaseauth.configs.getHashConfig` permission by
  default". Plan an explicit grant; don't discover this during a migration.
- **Import works the same way in reverse** (`auth:import` with `--hash-algo`
  accepting `BCRYPT`, `SCRYPT`, `STANDARD_SCRYPT`, `PBKDF2_SHA256`, the HMAC and
  SHA families, plus `--hash-input-order`), and `importUsers` takes up to 1,000
  users per call. Also: "If you import an account with a UID that already
  exists, then the account will be overwritten", and UIDs "should be unique
  among all accounts in your Firebase projects".

**What migrating away actually costs:** re-pointing the SPA at a new SDK;
replacing token verification in the API (cheap — it is one middleware); carrying
`uid` as the stable key so Postgres rows survive untouched (worth designing for
now, whichever provider wins); and either reimplementing Firebase's scrypt in
the successor or forcing a password reset for every user. The last item is the
only expensive one, and it is avoidable if the destination supports custom hash
verification.

---

## 7. GCP interaction — and ticket 18

**What touches the Cloud Run deployment, favourably:**

- **No secret to manage.** On Cloud Run the Admin SDK initialises from
  Application Default Credentials via the service's own service account, so
  `verifyIdToken` needs no service-account JSON in Secret Manager. Compare the
  alternative of a vendor API key per environment. (Manual verification against
  the public X.509 certs needs no credential at all — only outbound HTTPS and a
  key cache.)
- **Same project, same console, same IAM.** Identity Platform is enabled in the
  GCP project by a console toggle
  ([Sign in users with email](https://docs.cloud.google.com/identity-platform/docs/sign-in-user-email));
  the page states no separate API-enablement or billing prerequisite.
  Audit logs land in the same Cloud Logging. Blocking functions, if ever wanted,
  are Cloud Run functions in the same project — "Your function must respond
  within seven seconds", after which "Identity Platform returns an error, and
  the client operation fails", quota "Blocking function invocations per
  project | 4,000 requests/minute".
- **Request quotas are nowhere near binding:** "Queries per project | 180,000
  requests/minute", "Token exchange per project | 18,000 exchanges/minute",
  "Registered user accounts | Unlimited".

**The billing-account coupling, stated plainly:**

Choosing Identity Platform **adds a per-MAU SKU to the same billing account that
already carries Cloud Run, Secret Manager and Artifact Registry.** That is a
real coupling in the sense ADR 0003 cares about — one more line on one bill.
But it is weaker than the four allowances ticket 18 is gating on, for one
documented reason: **Identity Platform is not in the Cloud Free Tier table**
(§5, point 1). Ticket 18's premise — "[e]very GCP free allowance this topology
depends on is per *billing account*, aggregated across projects", confirmed on
five Google pages — is a statement about Free Tier allowances. Identity
Platform's 50,000 MAUs are not one of those; they are the zero-priced band of a
tiered SKU.

**Does it interact with ticket 18? Materially, no — and it does not widen
ticket 18's gate.**

1. Identity Platform does **not** add a fifth contended Free Tier allowance,
   because it has no Free Tier allowance to contend over.
2. Even on the pessimistic reading of §5 — that the 50,000-MAU band aggregates
   per billing account — the question becomes "do all projects on this billing
   account together exceed 50,000 monthly active authenticated users?" For a
   single-author hobby project that is not a risk worth a second billing
   account. Contrast Secret Manager's version budget, where one unrelated
   project can plausibly eat the allowance.
3. Ticket 18's checklist asks, per linked project, whether it touches **Secret
   Manager versions, Cloud Build minutes, Artifact Registry storage or Cloud
   Run**. Identity Platform adds **no fifth item to that list**. If ticket 18
   concludes a second billing account is warranted, Identity Platform follows
   the projects without complicating the move; if it concludes the existing
   account is fine, Identity Platform does not change that.

**One genuine new dependency:** the SPA's sign-in path now depends on Google API
availability (`identitytoolkit.googleapis.com`, `securetoken.googleapis.com`)
in the browser, which is the same blast radius as Cloud Run itself. Whether
that concentration is a virtue (one vendor, one bill, one IAM) or a vice (one
outage) is a judgement for the parent decision, not a documented fact.

---

## The weak spot: account management UI — what we would have to build

**There is no hosted account-management UI, and no first-party Svelte component
of any kind.** This is the clearest cost of choosing Identity Platform, and it
is worth stating as a build list rather than as a caveat.

What Google provides: a sign-in/sign-up component library for **React, Shadcn
and Angular** (FirebaseUI, per
[FirebaseUI for web](https://firebase.google.com/docs/auth/web/firebaseui),
fetched 2026-11-08) covering "email/password, email link, phone auth, OAuth
providers, and multi-factor flows" — i.e. `SignInAuthScreen` and
`SignUpAuthScreen`. It mentions no password-reset screen, and it "provides no
profile-management or delete-account UI"; even sign-out is "use the standard
Firebase Authentication sign-out API". There is **no Svelte package** (§3:
`@firebase-oss/ui-svelte` and `@invertase/firebaseui-svelte` are both 404 on
npm), so none of that library is available to this project anyway. The Google
Cloud console's Users page is an operator tool, not an end-user one.

So in a Svelte 5 SPA, every screen below is ours to build, against documented
SDK calls:

| Screen | SDK surface | Notes |
|---|---|---|
| Sign up | `createUserWithEmailAndPassword` | Password "[m]ust be at least six characters long" (Manage Users) — enforce something stronger ourselves |
| Sign in | `signInWithEmailAndPassword` | |
| Email verification | `sendEmailVerification`, or Admin `generateEmailVerificationLink` + Resend | Plus a landing route for the `continue_uri` |
| Forgot password | `sendPasswordResetEmail`, or Admin `generatePasswordResetLink` + Resend | |
| Change password | `updatePassword` (client) or Admin `updateUser` | Needs a recent-login reauth step — `reauthenticateWithCredential` |
| Change email | `updateEmail` / `generateVerifyAndChangeEmailLink`, or Admin `updateUser` | Same reauth requirement; verify the new address |
| Profile (display name, photo) | `updateUser`'s `displayName`, `photoURL` | Or keep profile fields in Postgres and skip Google's copy entirely |
| Delete account | our API → `deleteUser(uid)` + local cascade (§2) | Needs a confirmation flow and a reauth step |
| Sign out | `signOut`; optionally Admin `revokeRefreshTokens(uid)` | See the revocation gap below |

A realistic read: this is a handful of forms plus two email-landing routes — a
few days of work, not a week, and nothing exotic. The cost is not difficulty but
that it is **entirely ours**, including the design, the error copy, the reauth
UX and the accessibility, and that it can never be delegated to a hosted page
later.

**One security consequence of the token design, worth building for.**
`verifyIdToken(token, true)` can check revocation, but "performing this check on
your server is an expensive operation, requiring an extra network round trip",
and the suggested alternative is Firebase Security Rules (Manage Session
Lifetimes) — which is useless to a Postgres-backed API that never touches
Firestore. **GAP:** no page states how long it takes for a delete, disable or
revocation to invalidate ID tokens already in circulation; the page says only
that "you can determine a token has been revoked only by requesting the token's
status". The practical implication is a **window of up to one hour** (the token
lifetime) in which a deleted or disabled user's token still verifies, unless we
pay the `checkRevoked` round trip on every request or keep our own revocation
list in Postgres. For a delete-account flow whose whole point is to cascade the
user's data away, that window needs a deliberate answer. What would settle the
timing: measuring it against a live project.

---

## Summary against the rubric

| # | Item | Verdict |
|---|---|---|
| 1 | Separate FE/BE domains | **Pass.** Bearer ID token, RS256, 1-hour lifetime, SDK auto-refresh at 5 min to expiry; session is deliberately single-origin on the SPA and only the token crosses; Google's endpoints are CORS-open (measured). No page names the topology verbatim — the one soft spot. |
| 2 | FK cascade | **Pass, by inversion.** User lives in Google; our API can own deletion via Admin `deleteUser`, so the cascade runs from our own statement. A real deletion *event* exists two ways — 2nd-gen `onUserDeleted` (at-least-once via Eventarc, but **Preview, no SLA**) and GA audit logs on `DeleteAccount` (needs a log sink). Landmine: `deleteUsers([...])` fires no events. |
| 3 | SDK maturity | **Mixed.** `firebase` 13.2.0 and `firebase-admin` 14.5.0 (Node ≥22, ESM, typed) are healthy; ~34 KB gzip for the auth slice (measured). **No Svelte support anywhere in FirebaseUI** — React/Angular only. SDK itself is framework-agnostic and wraps fine in runes. |
| 4 | Email and the sender | **Pass, and strongly.** Email/password and email-*link* sign-in; **Resend works two ways** — `CUSTOM_SMTP` in the Identity Platform config, or Admin-SDK-generated links sent entirely by us. Verification links are first-class. Open: whether the per-day send caps apply under custom SMTP; conflicting pages on whether a custom link domain needs Firebase Hosting. |
| 5 | Free tier and the cliff | **Pass.** 50,000 MAU at $0.00 as the first band of a tiered SKU (not a trial); first charge is the 50,001st MAU at **$0.0055**. Real-world cliff is the no-billing-instrument Spark caps (3,000 DAU, 150 reset emails/day), which ADR 0004's billing account already clears. |
| 6 | Exit path | **Good, with a KDF caveat.** No self-hosting. `auth:export` yields users with `passwordHash`/`salt` — but only Google's modified scrypt, needing the project's signer key and cost parameters, and Editor/Owner (or `getHashConfig`) to read. |
| 7 | GCP interaction | **Low coupling.** Adds a per-MAU SKU to the same billing account, but **Identity Platform is absent from the Cloud Free Tier table**, so it adds no fifth contended allowance and does not widen ticket 18. Bonus: no service-account secret needed on Cloud Run (ADC). Per-project vs per-billing-account MAU aggregation is **undetermined from docs** and immaterial at this scale. |

## Open questions, and what would settle each

1. **Do authorized domains gate email/password sign-in from a non-listed
   origin?** Docs are silent for non-redirect flows. Settle by signing in from
   an unlisted domain against a real project.
2. **Are `onUserCreated`/`onUserDeleted` available to a GCP-only Identity
   Platform project (never set up as a Firebase project)?** Settle by deploying
   one. And they are Preview regardless.
3. **Do the per-day email send caps apply when `method = CUSTOM_SMTP`?**
   Settle by exceeding 150 password-reset sends in a day, or by support.
4. **Does a custom auth-email domain require Firebase Hosting?** Two Google
   pages read differently. Settle by configuring one without Hosting and reading
   the link host.
5. **Is the 50,000-MAU band aggregated per project or per billing account?**
   Settle via the Cloud Billing SKU detail or a BigQuery billing export across
   two projects on one account.
6. **How long does a deleted/disabled user's ID token keep verifying?**
   Undocumented; assume up to the one-hour lifetime. Settle by measurement.

## Sources

All fetched 2026-11-08. None of the documentation pages carries a published
last-updated date; npm timestamps are in §3.

- [Identity Platform pricing](https://cloud.google.com/identity-platform/pricing) (tables read from raw HTML; renders client-side)
- [Firebase pricing](https://firebase.google.com/pricing)
- [Google Cloud free cloud features](https://docs.cloud.google.com/free/docs/free-cloud-features)
- [Identity Platform quotas and limits](https://docs.cloud.google.com/identity-platform/quotas)
- [Firebase Authentication usage and limits](https://firebase.google.com/docs/auth/limits)
- [Verify ID Tokens](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Manage Session Lifetimes](https://firebase.google.com/docs/auth/admin/manage-sessions)
- [Manage Session Cookies](https://firebase.google.com/docs/auth/admin/manage-cookies)
- [`User` JS reference (`getIdToken`)](https://firebase.google.com/docs/reference/js/auth.user)
- [Authentication State Persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence)
- [Best practices for `signInWithRedirect`](https://firebase.google.com/docs/auth/web/redirect-best-practices)
- [Manage Users (Admin SDK)](https://firebase.google.com/docs/auth/admin/manage-users)
- [Authentication triggers (Cloud Functions)](https://firebase.google.com/docs/functions/auth-events)
- [Blocking functions](https://docs.cloud.google.com/identity-platform/docs/blocking-functions)
- [Identity Platform audit logging](https://docs.cloud.google.com/identity-platform/docs/audit-logging)
- [Generating Email Action Links](https://firebase.google.com/docs/auth/admin/email-action-links)
- [Use a custom domain for Authentication emails](https://firebase.google.com/docs/auth/email-custom-domain)
- [Identity Platform `Config` REST reference](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/Config)
- [Sign in users with email (Identity Platform)](https://docs.cloud.google.com/identity-platform/docs/sign-in-user-email)
- [Monitoring billing for tenants](https://docs.cloud.google.com/identity-platform/docs/multi-tenancy-billing)
- [`auth:import` and `auth:export`](https://firebase.google.com/docs/cli/auth)
- [FirebaseUI for web](https://firebase.google.com/docs/auth/web/firebaseui)
- npm registry: `firebase`, `firebase-admin`, `firebaseui`, `@firebase-oss/ui-react`, `@firebase-oss/ui-core`, `@invertase/firebaseui-react`, `@invertase/firebaseui-angular`; 404s for `@firebase-oss/ui-svelte` and `@invertase/firebaseui-svelte`

**Dead links encountered** (recorded so the next reader does not repeat them):
`/identity-platform/docs/export-users`, `/identity-platform/docs/view-usage`
and `/identity-platform/docs/monitoring-usage` all return 404; the pricing page
links a "Viewing usage" page that does not resolve under those paths.

**Note on repo cross-references:** this ticket cites
`docs/adr/0003-neon-as-the-data-platform.md` and
`docs/adr/0004-api-as-a-container-on-cloud-run.md`. Neither file exists in the
repo as of commit `16a29ea` — `docs/adr/` holds only 0001 and 0002. Their
content is taken from the ticket's and map's summaries of them.
