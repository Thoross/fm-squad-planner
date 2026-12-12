# Better Auth, self-hosted in our own API, as the identity provider

Research findings for `$FM_VAULT/Server Issues/server-half/issues/20-research-better-auth-self-hosted.md`
— one of six candidate studies behind the identity-provider re-decision (ticket 27).
Facts and citations only. This file decides nothing and provisions nothing.

- **Researched:** 2026-11-08. Every page below was read on that date. Better Auth's
  documentation pages carry **no "last updated" line**, so pages are dated by the
  read date only; where a fact is version-sensitive it is pinned to the package
  version instead. Neon pages carry their own "Last updated" line and it is given.
- **Sources:** `better-auth.com/docs` (the library's own documentation, fetched both
  rendered and as its `.mdx` source so that component-rendered tables and callouts
  are not lost), the `better-auth` package metadata on the npm registry,
  `github.com/better-auth/better-auth`, `better-auth.com/pricing`, and `neon.com/docs`
  where the managed wrapper's behaviour must be separated from the library's.
  Primary sources only.
- **Version pinned:** `better-auth` **1.7.18**, published **2026-11-05**, license
  **MIT**, `"type": "module"`, types at `./dist/index.d.mts`.
  Source: [npm registry metadata for `better-auth`](https://registry.npmjs.org/better-auth/latest)
  and [the registry's `time` map](https://registry.npmjs.org/better-auth) (read 2026-11-08).
- **Not verified by observation:** nothing was installed, no schema was generated, no
  `auth` schema was created in any Neon branch, no container was built. Items that
  documentation cannot settle say so and say what would settle them.

**The candidate in one line.** The open-source Better Auth library runs inside our own
Cloud Run API (ADR 0004); its four tables live in our own Neon Postgres (ADR 0003),
in a schema we name. Managed Better Auth is Neon hosting this same library, so this
candidate drops Neon-the-identity-product while keeping the one property ADR 0003
called load-bearing: the user row stays in Postgres.

---

## 1. Separate frontend and backend domains — **the decisive item**

**Documented and supported, by two distinct documented mechanisms, neither a roadmap
item.** Both are pages of the library's own current documentation, not community
threads. The caveats are real but they are about *cookies*, and neither mechanism
depends on a cookie crossing a registrable-domain boundary.

### Mechanism A — the Bearer plugin (the session token as a bearer token)

The [Bearer plugin](https://www.better-auth.com/docs/plugins/bearer) (read 2026-11-08)
documents exactly our shape. Add `bearer()` to `plugins`. On a successful sign-in the
session token is returned in a **`set-auth-token` response header**; the documented
pattern stores it client-side (the docs' own example uses `localStorage`) and sends it
as `Authorization: Bearer <token>`. The page's §5 is titled *"Using Bearer Tokens
Outside the Auth Client"* and its example is a `fetch` to **`https://api.example.com/data`**
— a separate API origin — verified server-side with:

```ts
const session = await auth.api.getSession({ headers: req.headers });
if (!session) return res.status(401).json({ error: "Unauthorized" });
```

Properties, from the same page plus
[Session management](https://www.better-auth.com/docs/concepts/session-management) and
[the options reference](https://www.better-auth.com/docs/reference/options) (both read 2026-11-08):

| Property | Value |
|---|---|
| Token identity | The **session token itself** — "an opaque, secret-signed session identifier" ([Cookies](https://www.better-auth.com/docs/concepts/cookies)) |
| Lifetime | The session's: `session.expiresIn` default **604800 s (7 days)**, refreshed every `session.updateAge` default **86400 s (1 day)** |
| Algorithm | None — not a JWT. Signing is optional: `requireSignature` (boolean), **default `false`**, documented only as "Require the token to be signed" |
| Refresh flow | Rolling. The session's `expiresAt` resets to now + `expiresIn` whenever it is used after `updateAge`. No separate refresh token |
| Revocation | **Immediate**, because `auth.api.getSession` hits the `session` row. `revokeSession` / `revokeOtherSessions` / `revokeSessions`; `changePassword({ revokeOtherSessions: true })` |
| Cookie requirement | **None.** The whole point of the plugin |

The page's own warning, quoted exactly: *"Use this cautiously; it is intended only for
APIs that don't support cookies or require Bearer tokens for authentication. Improper
implementation could easily lead to security vulnerabilities."* Read literally that
describes an API that cannot use cookies — which, across two registrable domains in
Safari, is ours.

**What the documentation does not state:** the token format, and what `requireSignature`
actually changes. The page says so itself by omission. **What would settle it:** reading
`packages/better-auth/src/plugins/bearer` in the repo, or enabling the plugin and
inspecting a `set-auth-token` value. Neither was done here.

### Mechanism B — the JWT plugin (and this is the origin of Neon's "15-minute Ed25519")

The [JWT plugin](https://www.better-auth.com/docs/plugins/jwt) (read 2026-11-08):
a `/token` endpoint returns a JWT; `/api/auth/jwks` serves the public key; the default
algorithm is **"EdDSA with the Ed25519 curve"**; **"The expiration time is set to 15
minutes."** Keys live in a `jwks` table in our database, private key encrypted
**AES-256-GCM** by default; rotation is **off by default**, enabled with
`rotationInterval`, old key valid for a `gracePeriod` defaulting to **30 days**; tokens
carry a `kid` and the docs advise refetching JWKS on an unknown `kid`.

Its stated purpose — *"Authenticate users with JWT tokens in services that can't use
the session"* — and its warning — *"This plugin is not meant as a replacement for the
session. It's meant to be used for services that require JWT tokens."*

**This is the finding that reconciles ticket 17's Neon conflict.** The "15-minute
Ed25519 bearer token" Neon's JWT guide documents is not something Neon built for
standalone architectures; it is **this library's JWT plugin at its defaults**, which we
get identically by running the library ourselves — with one thing Neon withholds:
Neon's guide says *"Custom claims are not supported at this time"*
([Neon JWT plugin guide](https://neon.com/docs/auth/guides/plugins/jwt), Neon, last
updated **2026-11-05**), whereas self-hosting the plugin puts claim construction in our
own config. Self-hosting is therefore a **superset** of the managed JWT path, and the
15-minute expiry and the 30-day rotation grace period become ours to tune rather than
Neon's to choose.

### Which of Neon's stated limitations are the library's, and which are the wrapper's

| Neon's statement | Whose limitation |
|---|---|
| "Standalone frontend + backend · 🔜 Coming soon"; "Architectures where frontend and backend are separate deployments … are not yet supported" ([Neon roadmap](https://neon.com/docs/auth/roadmap), last updated **2026-09-17**, re-read 2026-11-08) | **The wrapper's.** It is a statement about Neon's own SDK packaging and supported-framework matrix, not about the library. The library documents the bearer and JWT paths itself |
| "these cookies cannot be securely shared between frontend and backend applications on different domains" (same page) | **Neither — it is a true statement about browsers**, and the library says the same thing in its own words (below). It is a limitation of *cookie* sessions, which both bearer mechanisms sidestep |
| Supported frameworks: Next.js, Vite + React, React + React Router, React + TanStack Router. **SvelteKit appears nowhere on the page, in either column** (same page) | **The wrapper's, decisively.** The library ships a first-party SvelteKit integration and a `better-auth/svelte` client export — see item 3 |
| "Managed Better Auth cookies default to `SameSite=Strict`" ([Neon auth troubleshooting](https://neon.com/docs/auth/troubleshooting), via ticket 17's findings, 2026-11-07) | **The wrapper's.** The library's default is **`SameSite=Lax`**: "Session cookies use the `SameSite=Lax` attribute by default" ([Security](https://www.better-auth.com/docs/reference/security), read 2026-11-08) |
| "Custom claims are not supported at this time" (Neon JWT guide, 2026-11-05) | **The wrapper's.** Self-hosted, the JWT plugin's claims are configured by us |

**No conflict exists inside Better Auth's own documentation on this item.** The conflict
ticket 17 found is between two *Neon* pages and both are re-confirmed above with their
dates. Recorded, not arbitrated.

### The cookie caveat, stated in the library's own words

[Cookies](https://www.better-auth.com/docs/concepts/cookies) (read 2026-11-08) has a
section headed *"Safari, ITP, and Cross-Domain Setups"*. Quoting: *"If your Better Auth
API is hosted on a different domain than your frontend, Safari may block authentication
cookies entirely."* Its worked example — frontend `https://app.domainB.com`, API
`https://domainA.com`, `fetch(..., { credentials: "include" })` — is precisely our
topology, and the stated symptoms are *"sessions not persisting, `Set-Cookie` being
ignored, users appearing logged out after login or auth working in Chrome but failing
in Safari."* Two documented solutions, and only two: **a reverse proxy** putting
`/api/auth/*` on the frontend's own origin (Netlify and Vercel examples given), or **a
shared parent domain** (`app.example.com` / `api.example.com`) with
`advanced.crossSubDomainCookies: { enabled: true, domain: "example.com" }`.

Two consequences for us. First, **the shared-parent-domain solution is a library
first-class feature**, and if ticket 15 and the client's ticket 13 land both halves
under one registrable domain then this item collapses to a four-line config change and
cookies stay `SameSite=Lax`. Second, **if the domains genuinely differ, go bearer, not
cookies** — the library's own guidance is that cross-domain cookies need a workaround,
and the bearer plugin is not a workaround but a documented alternative.

### What must be configured either way

`trustedOrigins` ([options reference](https://www.better-auth.com/docs/reference/options),
read 2026-11-08): defaults to trusting `baseURL` alone; accepts a static array, a
function (whose `request` argument is *"undefined during initialization and direct
`auth.api` calls"*), or wildcards (`*` does not cross `/`, `**` does, `?` matches one
non-`/` character). [Security](https://www.better-auth.com/docs/reference/security) says
what it protects: *"Each request's `Origin` header is verified to confirm it comes from
your application or another explicitly trusted source. Requests from untrusted origins
are rejected."* Plus Fetch-Metadata first-login CSRF protection on the sign-in/sign-up
email routes, which **blocks** a cookie-less request arriving with
`Sec-Fetch-Site: cross-site` and `Sec-Fetch-Mode: navigate`. The SPA's origin must
therefore be in `trustedOrigins`, and CORS must be configured on the Cloud Run service
itself — the library does not set CORS headers for us; the
[installation guide's](https://www.better-auth.com/docs/installation) framework examples
import a framework CORS middleware (for example `hono/cors`).

One trap worth recording, from Security §6: *"These checks run only for requests that
reach `auth.handler`. A direct `auth.api` call skips them, even when you pass the
browser's headers."* Our own API routes calling `auth.api.getSession` get **no** origin
validation for free; the page gives the explicit remedy,
`(await auth.$context).isTrustedOrigin(origin)`.

**Verdict on item 1: favourable.** A documented, supported, non-roadmap topology, by two
mechanisms, in the library's own docs — and the thing Neon lists as "coming soon" turns
out to be the wrapper's packaging, not the library's capability.

---

## 2. What it does to the foreign-key cascade — **the gate**

**The cascade survives as a real foreign key. This is the strongest finding in the
study, and it is the only candidate of the six for which item 2 is a non-event.**

### Where the user record lives

In a table named `user` **in our own Postgres database**. Better Auth requires four
core tables — `user`, `session`, `account`, `verification`
([Database](https://www.better-auth.com/docs/concepts/database), read 2026-11-08) —
created in the database we hand it. Nothing is held outside Postgres, so item 2's
"if outside Postgres" branch — webhooks, JIT provisioning, delivery guarantees,
signature verification, replay — **does not arise at all**. No webhook needs verifying
because there is no vendor to send one.

### It can be namespaced, and this is documented

The [PostgreSQL adapter](https://www.better-auth.com/docs/adapters/postgresql) (read
2026-11-08) documents two ways to put the tables in a non-default schema:

- **`database.schemaName`** in the config — applies to **both runtime queries and CLI
  migrations**; the CLI creates the schema if needed and **"ignores same-named tables in
  other schemas"**.
- **PostgreSQL `search_path`** — via the `pg` Pool's `options` (`-c search_path=auth`),
  a connection-string option, or `ALTER ROLE`. With this route the CLI expects the
  schema to exist already.

If both are set, `schemaName` wins. The role must be able to create the schema and
tables, or the schema must be pre-created and granted.

So `schemaName: "auth"` reproduces, in our own database, exactly the shape ADR 0001
assumed — ADR 0001's `auth.users` becomes `auth."user"` — and **the three `auth.users`
references ADR 0001 flagged become a one-word rename, not a redesign**. Postgres
foreign keys cross schemas freely, so `saves.user_id uuid references auth."user"(id)
on delete cascade` is a plain constraint in the same database, in the same transaction,
with the same guarantees ADR 0001 relied on.

### The id type lines up with ADR 0001's `uuid`

ADR 0001 makes `user_id` a `uuid`. `advanced.database.generateId` accepts **`"uuid"`**:
*"the Better-Auth CLI will generate or migrate the schema with the `id` field as a UUID
type"*, and *"except adapters that use `PostgreSQL` where we allow the database to
generate the UUID automatically"* (Database, ID generation). So the `user.id` column is
a native Postgres `uuid`, generated by Postgres, and the FK is type-clean without a cast
or a mapping table. `generateId` also accepts `false` (database generates all ids),
`"serial"`, or a per-model function returning `false` to defer to the database for
specific models.

### Does it own its migrations, and would they fight ADRs 0001/0002?

It owns its four tables' DDL and nothing else, and we can choose how that DDL reaches
the database:

- **`npx auth@latest migrate`** — *"checks your database and offers to add missing
  tables and columns"*, and is **"only supported for the built-in Kysely adapter"**
  (Database). With `schemaName` set, *"generated migrations begin by creating the schema"*.
- **`npx auth@latest generate`** — emits a **plain `.sql` file** under the built-in
  Kysely adapter, or ORM schema for Prisma/Drizzle.
- **`getMigrations` from `better-auth/db/migration`** — programmatic, Kysely-backed
  databases only (SQLite/D1, PostgreSQL, MySQL, MSSQL), not Prisma or Drizzle.

**No conflict with ADRs 0001/0002 if we take `generate`, not `migrate`.** `generate`
hands us SQL we commit into our own migration sequence, so one tool and one ordering owns
the database; the auth DDL simply becomes the earliest migration, since our tables
reference its `user` table. Taking `migrate` instead would mean two migration authorities
against one database, and its "offers to add missing columns" behaviour is interactive
and schema-diff-driven — the thing to avoid. `schemaName` plus the CLI's documented
habit of ignoring same-named tables in other schemas also means a `user` table of ours
in `public` would not confuse it, though we have none (ADR 0001: *"No application-level
`users` table"*).

### Can account deletion originate in our own API?

**Yes, and nowhere else — there is no vendor console to race with.**
[User & Accounts](https://www.better-auth.com/docs/concepts/users-accounts) (read
2026-11-08) documents *"a utility to hard delete a user from your database"*, disabled
by default, enabled with `user.deleteUser.enabled: true`, then `authClient.deleteUser`
(or `auth.api` server-side). Options:

- `sendDeleteAccountVerification({ user, url, token })` — an emailed confirmation whose
  URL deletes on access; **we send the mail**, so this is a Resend call (item 4).
- The user must be signed in to the account being deleted, and must present a valid
  password (or go through the verification link).
- **`beforeDelete` and `afterDelete` hooks** — *"called before the user is deleted"* /
  *"after the user is deleted"*, either of which can *"perform any cleanup or additional
  checks"*, and `beforeDelete` can abort.

A hard delete of the `user` row is what fires `on delete cascade` down ADRs 0001/0002.
The hooks are a belt-and-braces path for anything outside the FK graph (object storage,
say) — not a replacement for the cascade, which is the point.

**Verdict on item 2: favourable, and uniquely so.** The user row is a table we own, in
the schema we name, with a `uuid` primary key, in the same database and the same
transaction as the data that references it. Ticket 26 — which exists to invent a
replacement for the cascade — **does not need to apply to this candidate**, and ticket
11 keeps its database-level path.

---

## 3. Client SDK maturity

**First-party SvelteKit support, and this is the sharpest contrast with Managed Better
Auth, which lists no SvelteKit at all.**

- **A dedicated subpath export exists**: `better-auth/svelte`, typed, with
  `./dist/client/svelte/index.d.mts` and an ESM default — straight from the published
  package's `exports` map ([npm metadata](https://registry.npmjs.org/better-auth/latest),
  v1.7.18, read 2026-11-08). Client docs: *"Better Auth offers a client library
  compatible with popular frontend frameworks like React, Vue, Svelte, and more"*
  ([Client](https://www.better-auth.com/docs/concepts/client)).
- **Svelte 5 and SvelteKit are declared peer dependencies**: `"svelte": "^4.0.0 || ^5.0.0"`
  and `"@sveltejs/kit": "^2.0.0 || ^3.0.0"`, both optional via
  `peerDependenciesMeta`. Same source. So Svelte 5 is supported by declaration, at the
  current version.
- **A first-party SvelteKit integration page** exists
  ([SvelteKit](https://www.better-auth.com/docs/integrations/svelte-kit), read
  2026-11-08): `svelteKitHandler({ event, resolve, auth, building })` in `hooks.server.ts`;
  a `sveltekitCookies(getRequestEvent)` plugin that must be **last** in the plugins array
  so cookies set during server actions land; and the explicit caveat that the handler
  **does not populate `event.locals`** — you call
  `auth.api.getSession({ headers: event.request.headers })` in `handle` and set
  `event.locals.session` / `event.locals.user` yourself. `getRequestEvent` needs
  **SvelteKit ≥ 2.20.0**.
- **State of the Svelte 5 story, honestly:** the reactive client is **nano-store based**
  — *"The client use [nano-store] to store the state and reflect changes when there is a
  change like a user signing in or out affecting the session state"* — consumed as
  `$session.data`. The documented examples are **Svelte 4-era** (`on:click`, store
  auto-subscription) and **no runes-based API (`$state`/`$derived`) is documented**.
  Svelte 5 still supports stores and the `$` prefix, so this works; it is not idiomatic
  Svelte 5. **Documentation cannot settle whether a runes API is planned.** What would
  settle it: the repo's `src/client/svelte` source and its issue tracker.
- **Server side**: ESM-only — *"Note that CommonJS (cjs) isn't supported"*
  ([Installation](https://www.better-auth.com/docs/installation)) — with `"type": "module"`
  and `.d.mts` types in the package. TypeScript throughout; the library is written in
  TypeScript and type inference is a stated feature (Database: *"Type inference in your
  code will still use the original field names"* when tables are renamed).
- **Node 26**: the published package declares **no `engines` field**, so no Node floor or
  ceiling is asserted and **the documentation does not settle Node 26 compatibility**.
  Two positives: the default password hash is `scrypt`, *"natively supported by Node.js"*
  ([Email & Password](https://www.better-auth.com/docs/authentication/email-password)),
  and the library *"uses AsyncLocalStorage for async context tracking"* (Installation) —
  both plain Node APIs stable across versions. **What would settle it:** installing on
  Node 26 and running the suite, which is a ten-minute spike, not a research question.
- **Release cadence**: **954 published versions**, latest **1.7.18** on **2026-11-05**
  (npm `time` map). Alive and fast-moving — which is item 6's risk as much as item 3's
  reassurance: a patch-level stream this fast is upgrade work we own.

**Verdict on item 3: favourable with one honest asterisk** — SvelteKit is first-party and
Svelte 5 is a declared peer, but the reactive API is stores, not runes.

---

## 4. Email sign-in and the sender

**Fully favourable, and it is the inverse of Managed Better Auth's constraint: we send
every email ourselves, so Resend is not an integration question at all — it is just our
own code calling Resend.**

- **Email and password**: `emailAndPassword.enabled: true`
  ([Email & Password](https://www.better-auth.com/docs/authentication/email-password),
  read 2026-11-08). Without it, *"sign-in and sign-up with email and password are not
  allowed"*.
- **Verification links: yes, and we render them.** *"To enable email verification, you
  need to pass a function that sends a verification email with a link."* The
  `sendVerificationEmail` callback receives a **`url` containing the token**; the docs'
  example body is literally `// your email sending function`. There is **no built-in
  mail sender**, which is the whole point: **Resend becomes the sender with no SMTP
  relay, no shared sending domain, and no vendor templates.** Ticket 17's finding that
  Neon's shared sender *cannot send verification links at all*, and that a custom-SMTP
  Neon setup *"still sends Neon's default email templates"*, both **evaporate** here.
- `requireEmailVerification` gates login on verification; the docs note it *"only works
  if you have `sendVerificationEmail` implemented."*
- **Password reset**: `sendResetPassword`, same shape — our function, our mailer.
- **Email OTP**: the [Email OTP plugin](https://www.better-auth.com/docs/plugins/email-otp)
  (read 2026-11-08). We implement `sendVerificationOTP({ email, otp, type })`. Types
  `sign-in`, `email-verification`, `forget-password`. `otpLength` default **6**,
  `expiresIn` default **300 s**, `allowedAttempts` default **3**. The page advises not
  awaiting the send (timing attacks) and, on serverless, using `waitUntil` or similar —
  on Cloud Run with a long-lived container, a plain floating promise or the library's
  own background-task option covers it.
- **Account deletion confirmation** also routes through our mailer
  (`sendDeleteAccountVerification`, item 2).

So one Resend code path serves verification, reset, OTP and deletion confirmation, with
our own templates and our own sending domain. **Verdict on item 4: favourable, and it
removes ticket 16's hardest constraint rather than reshaping it.**

---

## 5. Free tier and the cliff

**There is no cliff. The library has no meter.**

- **MIT licensed** ([the repo](https://github.com/better-auth/better-auth), read
  2026-11-08; `"license": "MIT"` in the npm metadata for 1.7.18). Self-hosting is the
  default mode, not a paid tier.
- [better-auth.com/pricing](https://www.better-auth.com/pricing) (read 2026-11-08):
  *"The Better Auth framework is free and open source."* The paid thing on that page is
  a **separate optional managed service, "Better Auth Infrastructure"**, described on
  [its introduction page](https://www.better-auth.com/docs/infrastructure/introduction)
  as *"a paid service that extends your authentication system"* — a dashboard, abuse
  protection, audit logs, email/SMS, enterprise features — reached by adding a `dash()`
  plugin from `@better-auth/infra`
  ([Dashboard plugin](https://www.better-auth.com/docs/infrastructure/plugins/dashboard),
  read 2026-11-08). Its plans: **Starter $0/mo** (1 dashboard seat, 10,000 audit
  logs/mo at 1-day retention, 1,000 security detections/mo, community support),
  **Pro $20/mo** (unlimited seats, 20,000 audit logs/mo then $0.0001/event at 7-day
  retention, 10,000 detections/mo then $0.001/event, 1 SSO + 1 Directory Sync connection
  then $50/mo each, transactional email $0.001 and SMS $0.09, email support),
  **Enterprise** custom. Add-ons: custom dashboard domain $25/mo, log drain $25/mo.
- **The pricing page lists no MAU limit of any kind.** Contrast Managed Better Auth,
  which is metered: *"Free: Up to 60,000 MAU per project"* (verified in ticket 17's
  findings against Neon's own pages, 2026-11-07).
- **What triggers the first charge:** installing the `dash()` plugin and exceeding the
  Starter plan, or buying Pro. **Nothing in the authentication path itself bills.** We do
  not need `dash()`; nothing in items 1–4 or 6–7 depends on it.
- **Where our actual cliff is, then:** unchanged from ADRs 0003 and 0004 — Neon's free
  plan (1 GB storage per project, 100 CU-hours/project/month) and Cloud Run's free tier
  (2M requests, 180,000 vCPU-s, 360,000 GiB-s, 1 GB North American egress), both already
  verified in ticket 17's findings. Self-hosting adds to those two meters rather than
  introducing a third: four small tables, and the `/get-session` traffic the API serves
  anyway. The one new third-party meter is **Resend's**, which was already the decided
  provider.

**Verdict on item 5: favourable, and structurally so** — $0 here is not a tier that can
be fallen off, it is a licence.

---

## 6. The exit path

**Shortest of any candidate, because there is no vendor to exit from.**

- **Self-hosting option:** self-hosting *is* the deployment. MIT, no licence key, no
  phone-home in the auth path.
- **User export, including password hashes:** the hashes are rows in our own `account`
  table, in a column named `password`, readable with `SELECT`. The library's own
  [Supabase migration guide](https://www.better-auth.com/docs/guides/supabase-migration-guide)
  (read 2026-11-08) proves the mechanism in the inbound direction: it reads Supabase's
  `encrypted_password` and inserts straight into our table —
  `INSERT INTO "account" ("id", "userId", "providerId", "accountId", "password", "createdAt", "updatedAt")`
  — then adapts verification rather than rehashing, under a heading *"Change password
  hashing algorithm"*: *"By default, Better Auth uses the `scrypt` algorithm to hash
  passwords. Since Supabase uses `bcrypt`, you'll need to configure Better Auth to use
  bcrypt for password verification"*, supplying `emailAndPassword.password.hash` /
  `.verify`. Equivalent guides exist for
  [Clerk](https://www.better-auth.com/docs/guides/clerk-migration-guide) and
  [NextAuth](https://www.better-auth.com/docs/guides/next-auth-migration-guide).
  Read in reverse, the same two facts are the exit: **the hashes are ours in a known
  format, and a receiving system can verify them by swapping its verify function** —
  the same trick, pointed the other way.
- **Custom hash on the way in, too:** *"You can pass custom password hashing algorithm
  by setting `password` option in the `emailAndPassword` configuration"* (the docs'
  example uses Argon2), so we could adopt a destination system's algorithm *before*
  migrating and leave with hashes it already accepts.
- **What migrating away actually costs:** the data move is a `pg_dump` of four tables.
  The cost is the **code** — our `auth.api` call sites, the SvelteKit `hooks.server.ts`
  handler, the client's `better-auth/svelte` usage, and whichever of bearer/JWT we chose.
  Sessions would not survive (opaque tokens), so every user signs in once. No export
  fee, no notice period, no data-residency negotiation.
- **The counterweight, recorded honestly:** the exit we are least likely to need is the
  one we would be *forced* into — an unmaintained dependency. 954 releases and a release
  five days before this study argue against abandonment but *for* upgrade load. Being
  MIT and vendored in our own container means a frozen version keeps working, which is a
  real option no managed candidate offers.

**Verdict on item 6: favourable, essentially unconstrained.**

---

## 7. GCP interaction

**One real coupling, already known and already recorded; nothing new.**

- **Cloud Run deployment:** the library is a dependency inside the API container ADR
  0004 already decided. It adds routes under `basePath`, default **`/api/auth`**
  (options reference), overridden if `baseURL` carries a path. No sidecar, no second
  service, no VPC — it talks to the same pooled Neon connection string the API already
  holds. Nothing in the documentation requires a platform feature Cloud Run lacks: the
  only runtime note in the installation guide concerns **Cloudflare Workers** needing
  `nodejs_compat` / `nodejs_als` flags for AsyncLocalStorage, which plain Node on Cloud
  Run provides natively.
- **The GCP billing-account coupling (ticket 18's open question):** self-hosting adds
  **`BETTER_AUTH_SECRET`** to Secret Manager — and, if JWT-plugin key encryption or
  versioned secrets are used, more. ADR 0004 records the free allowance as **6 active
  secret versions, 10,000 access operations and 3 rotation notifications per month, per
  billing account**, with disabled-but-not-destroyed versions still counting. So this
  candidate consumes **one to two of six** secret slots, on an allowance shared with any
  unrelated project on the same billing account. That is exactly the coupling ADR 0003
  rejected in Supabase, at ADR 0004's already-accepted smaller stakes, and it is **not
  specific to this candidate** — every candidate needs at least one secret. Worth noting
  that the library's secret rotation is *"non-destructive … within the same encryption
  format and purpose"* via a `secrets` option or `BETTER_AUTH_SECRETS`, with lazy
  re-encryption on next write and *"no database migration or downtime"*
  ([Security](https://www.better-auth.com/docs/reference/security)) — but a rotation
  scheme that keeps old versions alive argues against *disabling* superseded Secret
  Manager versions and for destroying them, exactly as ADR 0004 warns.
- **Nothing else touches GCP.** No OAuth consent screen (social sign-in is out of scope),
  no Identity Platform tenancy, no per-billing-account identity quota, no GCP-side MAU
  meter. The egress Better Auth adds is the SPA's own `/get-session` traffic against
  Cloud Run's 1 GB North American allowance, and small JSON at that.

**Verdict on item 7: favourable** — it is the only candidate that adds no new GCP
surface beyond a secret the API needs regardless.

---

## The operational cost, since the financial one is zero

The ticket asked for this priced as *work*, because that is this candidate's real bill.
Each line below is what the documentation says we take on; the sizing is judgement,
flagged as such.

| What we take on | What the docs say | Sizing (judgement, not sourced) |
|---|---|---|
| **Session table growth and cleanup** | The session-management page **does not cover purging expired rows at all** — no cleanup job, no TTL. The `verification` table *does* self-clean (`disableCleanup` default `false`: *"Disable cleaning up expired values when a verification value is fetched"*). `preserveSessionInDatabase` deliberately **keeps** revoked rows | One scheduled `DELETE FROM auth.session WHERE "expiresAt" < now()`. A Cloud Scheduler hit on an authenticated endpoint, or a `pg_cron`-style job. **Small** — hours — but genuinely ours, and at single-user scale the table is tiny |
| **Rate limiting** | Default **10 s window / 100 requests**, **disabled in development, enabled in production**; `/sign-in/email` tightened to 3 per 10 s; `twoFactor` paths 3 per 10 s. Storage default **`"memory"`**, and the docs say it *"may not be suitable for many use cases, particularly in serverless environments."* `storage: "database"` uses a `rateLimit` table and **requires the schema to exist** — *"make sure to run `migrate`"*, or `generate` under our own ORM. `auth.api` calls bypass rate limiting entirely. 429 responses carry `X-Retry-After` | **Real work, and easy to get wrong.** Cloud Run scales to multiple instances, so in-memory counters are per-process and the effective limit multiplies by instance count. Choose `"database"`, add the `rateLimit` table to our migration sequence, and accept that **the docs document no cleanup for that table either**. Call it a day, plus a second cleanup job |
| **Key rotation** | Two separate secrets. `BETTER_AUTH_SECRET` rotates non-destructively via versioned `secrets` / `BETTER_AUTH_SECRETS`, lazy re-encryption, no migration, no downtime. The JWT plugin's JWKS rotation is **off by default**, enabled with `rotationInterval`, `gracePeriod` default **30 days**, private keys AES-256-GCM in the `jwks` table | **Small if we take the bearer path** (no JWKS at all) and small-to-moderate if we take JWT. Interacts with ADR 0004's six-active-versions Secret Manager allowance — rotate by destroying, not disabling |
| **Library upgrades** | **954 releases**; 1.7.18 on 2026-11-05 | **The largest recurring line.** A fast patch stream on the component that holds the password hashes is not a dependency to let drift. Budget a recurring review; the MIT licence means a pin is always available as a fallback |
| **Email wiring** | We implement `sendVerificationEmail`, `sendResetPassword`, `sendVerificationOTP`, `sendDeleteAccountVerification` — four callbacks, one Resend client, our own templates | **Moderate, and mostly a gain**: it is template work we would want anyway, replacing a vendor's unbrandable mail that, in Neon's case, cannot send verification links at all |
| **Account-management UI** | **No first-party UI kit exists.** The docs cover the APIs — update user, change password, list/revoke sessions, delete account — and nothing more. The complete UI libraries found are **community** (a React/Solid `better-auth-ui`, a Svelte 5 port, a Nuxt one). Recorded as a negative finding from a search of the vendor's own site, not as a recommendation of any of them | **The biggest single item, and the one that bites the client repo, not this one.** Sign-in, sign-up, verify, reset, change-password, sessions list, delete-account — six or seven screens. Note that ADR 0004 records the author *already* reconsidering the SPA *because of* the account-management and admin sections, so some of this work is on the books whatever ticket 27 decides |
| **Admin tooling** | The optional paid Infrastructure dashboard (item 5) is the vendor's answer; the free `admin()` plugin gives APIs, not screens | **Deferrable.** Single-user scale makes `psql` the admin console for now |

## Plugins relevant later

All in the MIT package, none gated, all documented (read 2026-11-08):

| Plugin | Status |
|---|---|
| **Organisations** — [`organization()`](https://www.better-auth.com/docs/plugins/organization) | Present and deep. Orgs (create/update/delete/list/slug-check/set-active), members (list/add/update-role/remove/leave), invitations (send/accept/reject/cancel/get/list), roles (`owner`/`admin`/`member`, custom permissions via `createAccessControl`, optional runtime-created dynamic roles), optional teams. Adds `organization`, `member`, `invitation`, optional `organizationRole`, optional `team` + `teamMember`, and two new `session` fields (active org, active team). No pricing or plan gating on the page. **Contrast: Neon's roadmap marks Organization "⚠️ Partial"** (2026-09-17) |
| **Admin** — [`admin()`](https://www.better-auth.com/docs/plugins/admin) | Present. Create users, manage roles, ban/unban, impersonate. APIs, not UI |
| **MFA** — [`twoFactor()`](https://www.better-auth.com/docs/plugins/2fa) | Present. OTP (email/phone) and TOTP, backup codes, enable/disable, trusted devices, and its own 3-per-10 s rate limit on `/two-factor/*`. **Contrast: Neon's roadmap marks MFA "🔜 Coming soon"** (2026-09-17) |

On all three, self-hosting is **ahead of** the managed wrapper today.

---

## Conflicts and unsettled questions

**Vendor-page conflicts recorded, not arbitrated.** No conflict was found inside Better
Auth's own documentation. The conflict that opened this re-decision is between two
**Neon** pages and both were re-read on 2026-11-08 and stand as ticket 17 recorded them:

1. [Neon Managed Better Auth roadmap](https://neon.com/docs/auth/roadmap), last updated
   **2026-09-17** — "Standalone frontend + backend · 🔜 Coming soon"; separate-deployment
   architectures "are not yet supported"; cookies "cannot be securely shared between
   frontend and backend applications on different domains"; supported frameworks Next.js,
   Vite + React, React + React Router, React + TanStack Router; **SvelteKit absent**.
2. [Neon JWT plugin guide](https://neon.com/docs/auth/guides/plugins/jwt), last updated
   **2026-11-05** — "Separate frontend and backend domains" named as a use case; EdDSA
   (Ed25519); "Tokens expire in 15 minutes"; JWKS at
   `<YOUR_NEON_AUTH_URL>/.well-known/jwks.json`; "Custom claims are not supported at this
   time"; "This plugin is not a replacement for session management in web applications."

What this study **adds** is that the conflict is about the wrapper, and that the library
underneath documents both the bearer and the JWT path itself. That reframes the conflict
without resolving it for Managed Better Auth, which remains ticket 27's problem.

**Not settled by documentation, with what would settle each:**

- **Bearer token format and what `requireSignature` changes.** The plugin page states
  neither. *Settled by:* reading `packages/better-auth/src/plugins/bearer` in the repo,
  or enabling the plugin and inspecting a `set-auth-token` header.
- **Node 26.** No `engines` field in 1.7.18 and no stated Node floor or ceiling anywhere
  in the docs. *Settled by:* `npm i better-auth` on Node 26 and booting the handler — a
  spike, not research.
- **Whether a runes-based Svelte 5 client API exists or is planned.** The docs show
  nano-stores and Svelte 4-era examples only. *Settled by:* the `src/client/svelte`
  source and the project's issue tracker.
- **`rateLimit` and `session` table growth over time.** Neither page documents cleanup.
  *Settled by:* measurement after running, or by writing the two cleanup jobs and not
  needing to know.
- **Whether Better Auth's `migrate` and our own migration sequence can coexist.** The
  docs describe `migrate` as interactive and diff-driven but never address a second
  migration authority. *Settled by:* choosing `generate` and committing the SQL, which
  makes the question moot — the recommendation above.
- **Whether cross-domain bearer auth is sound end to end in Safari.** The bearer path
  avoids the cookie, but the sign-in request itself still crosses origins and the
  library's CSRF/Fetch-Metadata rules apply. *Settled by:* building the two-origin
  sign-in flow and testing it in Safari — the same empirical move ticket 01 made for
  Supabase, and the one thing in this study no amount of reading can replace.

## How this lands against the rubric

| # | Item | Self-hosted Better Auth |
|---|---|---|
| 1 | Separate frontend/backend domains | **Favourable.** Documented and supported, two mechanisms (bearer plugin; JWT plugin, EdDSA/Ed25519, 15 min). Not a roadmap item. Cookie-only sessions remain cross-domain-hostile and the library says so |
| 2 | Foreign-key cascade | **Favourable, uniquely.** `user` is our table, our schema (`schemaName`), native `uuid` id, same database — `on delete cascade` stays a foreign key. No webhooks, no JIT. Deletion originates in our API (`deleteUser` + `beforeDelete`/`afterDelete`) |
| 3 | Client SDK maturity | **Favourable.** First-party `better-auth/svelte` + SvelteKit integration; `svelte ^5` and `@sveltejs/kit ^2 \|\| ^3` declared peers; ESM-only, TS types. Asterisks: stores not runes, no declared Node engine range |
| 4 | Email sign-in and the sender | **Favourable.** Email+password and email-OTP; **we send every mail**, so Resend is direct, with our templates and verification *links*. Neon's shared-sender limits do not apply |
| 5 | Free tier and the cliff | **Favourable.** MIT, no MAU meter, no cliff. The only paid thing is an optional dashboard service (Starter $0, Pro $20/mo). Our meters stay Neon's and Cloud Run's |
| 6 | Exit path | **Favourable.** Self-hosting is the default; hashes are rows in our `account` table; custom `hash`/`verify` makes them portable. Cost is code, not data |
| 7 | GCP interaction | **Favourable.** A dependency in the existing container; adds 1–2 Secret Manager versions against ADR 0004's per-billing-account allowance of 6. No new GCP surface |
| — | Cost | **Work, not money.** Session and rate-limit cleanup jobs, `rateLimit` storage choice, upgrade discipline on a 954-release stream, four email callbacks, and ~6–7 account-management screens with no first-party UI kit |
