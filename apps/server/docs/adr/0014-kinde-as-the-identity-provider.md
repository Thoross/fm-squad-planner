# ADR 0014 — Kinde is the identity provider; users are mirrored into Postgres

Status: Accepted
Date: 2026-11-11
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/27-identity-provider-decision.md`
Builds on: ADR 0005 (domain layout), ADR 0013 (the Worker route), the six
candidate studies in `docs/research/` (tickets 20–25), and the mechanism
designed in ticket 26.
**Supersedes the identity half of ADR 0003, and amends ADRs 0001, 0002 and
0010**: see *Amendments*.

## Context

ADR 0003 adopted Neon with **Managed Better Auth** for identity. Its key
property was that the user row lived in our own Postgres, so the
`on delete cascade` in ADRs 0001 and 0002 is a real foreign key.

Ticket 17 then found that Neon's own roadmap lists "standalone frontend +
backend" as *coming soon*. It also says Managed Better Auth's cookies "cannot be
securely shared between … different domains". This project is exactly that
shape, so the identity half was reopened (ticket 27) and six candidates were
studied against one rubric.

The layout has since been settled. ADR 0005 and ADR 0013 put the client on the
apex and the API on `api.<domain>`, so **every environment with real auth is
same-site**. That removes the cross-origin problem for any provider whose session
can live on our own domain. **It does not remove it for Managed Better Auth.**
Its session lives on Neon's auth host, which is cross-site to our apex whatever
our layout. The documented ways around that are a reverse proxy in front of
Neon's host, or a 15-minute JWT that still has to be fetched cross-site first,
and Safari ITP blocks the cookie either way. So the trigger stands, and it is
narrower than it looked: it is about the managed wrapper, not a problem every
provider shares.

Two more points count against staying, apart from the session:
- Neon withholds custom JWT claims, so ADR 0010's `403 unverified` would need a
  lookup.
- Managed Better Auth runs only in AWS regions, which ties the database region
  to the auth product.

## Decision

**Kinde, on its Free plan, is the identity provider.** Users live in Kinde. Our
Postgres holds a mirror row per user, and every foreign key points at that row.

### Why a hosted provider, not self-hosted Better Auth

Self-hosted Better Auth was the strongest candidate on technical grounds:
- the cascade stays a real foreign key;
- it is $0 by licence;
- it has the cheapest exit.

The author ruled it out. Running auth ourselves means owning the security
surface (hashing, enumeration, lockout), purge jobs, a shared rate-limit store
on a multi-instance Cloud Run service, and upgrades on a very active release
stream. That is more operational ownership than this project wants. A hosted
provider takes that load, and we pay for it with ticket 26's mirror mechanism.

### Why Kinde among the hosted five

- **Cost:** 10,500 MAU free, no card required. Free publishes no overage rate
  and the next tier sells uncapped MAU, so the limit is a ceiling, not a meter,
  and $0 can't turn into a surprise bill. The cliff is a known $25/month (Pro).
- **Exit:** the best of the hosted options. Password hashes export free on every
  plan, as NDJSON with algorithm and salt config, Owner-only, after a wait of at
  least 48 hours. Leaving does not force everyone to reset their password.
- **Our API:** PKCE in the SPA and an RS256 access token to a separate API is
  Kinde's documented *option 1*, with no domain restriction. The token is checked
  against Kinde's JWKS with our own `aud`. The `user.deleted` webhook is an
  RS256-signed JWT checked against the **same JWKS**, so one verifier handles
  both.
- **Email:** Resend is documented by name as Kinde's custom SMTP sender, free on
  every plan.

Rejected:
- **Logto:** fails $0 on day one. A JWT for our own API needs an API resource,
  and the free production tier grants none ($24/month).
- **Auth0:** its exit is too costly. Hash export needs a paid plan plus an
  executive-level sign-off. It also has the weakest deletion signal of the six:
  unsigned log streams and no `user.deleted`.
- **Clerk:** the $25/month jump is triggered by features, not volume, and the
  "Delivered by Clerk" opt-out that Resend depends on may be Pro-only.
- **GCP Identity Platform:** billing sits on the GCP account, which is the
  coupling ADR 0003 rejected. Revocation can lag up to an hour, and bulk deletes
  fire no events.

### Environments and hostnames

| Ours (ADR 0005) | Kinde environment | Auth host |
|---|---|---|
| prod | production | `auth.<domain>` (Kinde custom domain) |
| staging | development | `auth.staging.<domain>` (Kinde custom domain; see open item 2) |
| local dev | development (shared with staging) | as staging |
| per-PR previews | none | local mode only, unchanged |

The custom domain is free on every Kinde plan, and Kinde's docs treat it as
required for a production SPA. Without one, the refresh cookie is third-party to
our apex, and Kinde's fallback is localStorage, which it calls unfit for
production. On `auth.<domain>` the cookie is **same-site with the apex**, the
same reasoning ADR 0005 already relies on. It is a CNAME on Cloudflare,
expected to be DNS-only so Kinde can issue its certificate.

Staging and local dev share one Kinde user pool. That is accepted.

### Tokens

- The SPA uses `@kinde-oss/kinde-auth-pkce-js`. The first-party SvelteKit SDK is
  server-only by construction, and the client is a static SPA (client ADR 0008).
- Our API **sets no cookie**. It receives `Authorization: Bearer` and verifies
  the RS256 signature, `iss` (one per environment), `aud` and `exp` with a
  standard JWKS library. No Kinde SDK is needed on the server.
- **The access-token lifetime is shortened from Kinde's 24-hour default** (about
  15 minutes is the working figure). An issued token stays valid after its
  account is deleted, so the lifetime is the revocation window. The exact
  figure, where the SPA keeps the token, and clock skew are ticket 06's.

### Verification

Kinde verifies email **by a code on its hosted page during sign-up**, not by a
link. ADR 0010's rule, that the API accepts only a verified identity and returns
`403 unverified` otherwise, still holds. It is met by construction, recorded as
an assumption: **Kinde issues no access token to an unverified user.** Kinde does
not document an `email_verified` claim in the access token. If the assumption
fails, the auth middleware reads verification from Kinde's Management API when it
first sees a subject, and caches the result on the mirror row.

Because Kinde's hosted page handles verification and reset, **no email link
targets `api.<domain>`**. The constraint client ticket 13 sent ("verification and
reset links target `api.<domain>`, which consumes the token and redirects") has
nothing left to apply to.

### The mirror (ticket 26's mechanism)

1. **Mirror table**:
   ```sql
   create table users (
     id      uuid primary key default gen_random_uuid(),
     subject text not null unique  -- Kinde's user id (the token's `sub`)
   );
   ```
   It is the FK target for every `user_id` in ADRs 0001 and 0002, all still
   `on delete cascade`. It has no profile fields. Its `id` is server-minted,
   which is the one deliberate exception to ADR 0001's defaultless UUIDs: the
   client never creates a user.
2. **Rows are created just in time, and only that way.** After verifying the
   token, the auth middleware runs `insert … on conflict (subject) do nothing`
   and then reads `id`. No creation webhook (Kinde's `user.created` also skips
   imported users).
3. **Deletion is ours, local first.** In one transaction: delete the `users` row,
   so the cascade removes everything, and insert the subject into
   `pending_identity_deletions (subject text primary key, requested_at
   timestamptz not null)`. Then call Kinde's `DELETE /api/v1/user`, and on success
   remove the outbox row. **The middleware returns `401` for any subject still in
   the outbox**, so a token issued before the delete cannot re-create the user.
   Self-deletion on Kinde's hosted pages is switched off where Kinde allows it.
4. **Reconciliation.** One multiplexing webhook handler per environment (Free
   allows one webhook per environment) at `/v1/identity-events`. It verifies the
   JWT against the JWKS, dedupes on `webhook-id`, checks `timestamp`, and treats
   `user.deleted` as an idempotent local delete. **A daily Cloud Scheduler
   sweep** is the guarantee: it retries the outbox, and deletes local rows whose
   subject Kinde no longer has. Kinde auto-disables a webhook after 72 hours of
   failures and queues nothing, so the sweep cannot be optional. **The maximum
   drift is 24 hours.**
   *As built (server v1 ticket 16):* Kinde's event JWT carries no `iss`, `aud`,
   `exp` or `sub`, so the webhook shares the access tokens' keys and JWKS cache
   but not their claim checks. An event is refused once its `timestamp` is over
   24 hours old: Kinde retries for about 13.5 hours, so a shorter cutoff could
   refuse its own retries. No `webhook-id` is stored, since the delete is
   idempotent and a duplicate changes nothing.
5. **RLS keeps its predicate.** The API sets our `users.id` per transaction.
   The mechanism is ticket 08's.

### Email

Kinde sends its auth mail (sign-up codes, sign-in codes, reset codes) from our
domain through **Resend over SMTP** (`smtp.resend.com:465`, user `resend`).
Anything the application sends goes through Resend's API. So ticket 16 has two
codepaths by force. Kinde's staging mail bypasses ADR 0012's API-enforced
allowlist, which is the case ticket 16 already holds as a constraint.

## Priced costs

**Money.** $0 up to 10,500 MAU per Kinde business. Past that, Pro is $25/month,
which also buys debranding, passkeys and longer audit logs. Nothing touches the
GCP billing account. On Free, the hosted sign-in screens carry Kinde branding
and audit logs keep one day.

**Work:**
- the mirror, outbox, sweep and webhook handler above;
- a JWKS verifier in the API;
- the vanilla PKCE SDK in the client;
- the account-management screens, which every candidate needed because none ships
  a Svelte account UI. How many of them become redirects to Kinde is a separate,
  open decision.

## Exit cost

The only vendor-coupled server code is the token verifier (plain JWKS, so it is
portable), the webhook handler and the sweep's Kinde client. Leaving means:
- export users with their hashes (Owner, 48 hours or more);
- import them into the next provider;
- rewrite `users.subject` from old ids to new;
- swap the client SDK.

No `user_id` changes, because the mirror's `id` is ours. This is the property
that makes a third re-decision cheaper than this one.

## Open items, checked by whoever builds auth first

None of these blocks the decision. Each names its fallback.

1. **Silent refresh with the vanilla SDK against `auth.<domain>`.** Kinde admits a
   `invalid_grant` refresh bug with custom domains and httpOnly cookies (React
   SDK FAQ). Fallback: Kinde's documented workaround, an explicit
   `refreshToken()` with `credentials: "include"`.
2. **A custom domain on the development environment.** Fallback: the
   `*.kinde.com` subdomain for staging and local dev.
   **Resolved 2026-11-15: Kinde allows it.** The development environment accepted
   `auth.staging.<domain>` on the Free plan (infra ticket 10). The fallback is
   not needed, so ADR 0015's localStorage flag stays off everywhere. Infra
   ticket 12 adds the CNAMEs and ticket 13 checks Kinde's verification.
3. **No token before verification.** Fallback: the Management API lookup
   described under *Verification*.
   **Resolved 2026-12-21: Kinde issues none.** On the development environment, a
   sign-up abandoned at the emailed code created no user and issued no token
   (server v1 ticket 22). The fallback is not needed for self sign-up. Imported
   and admin-created users were not tested.

## Amendments

- **ADR 0003.** Its section *Managed Better Auth keeps the user record inside
  Postgres* is **superseded by this ADR**. Neon stays the database, and the rest
  of 0003 stands. The superseded reasoning is kept as history, not rewritten.
- **ADR 0001.** `auth.users` becomes `users (id, subject)` as above, and
  `saves.user_id` cascades from it. The partial unique index decision is
  unchanged.
- **ADR 0002.** The cascade that reaches a player "through ADR 0001, at
  `auth.users`" now starts at `users`. No other change.
- **ADR 0010, section 5.** "Whether an unverified user is issued a session at all
  is the identity provider's concern": the answer is no, by Kinde's sign-up flow,
  under the assumption and fallback above. The `403 unverified` mapping stays.

## Consequences

- **Ticket 06 (the cross-origin session model) narrows.** The API sets no
  cookie, so its CORS **needs no credentials**, which drops that part of client
  ticket 13's constraint. What is left: where the SPA keeps the access token, its
  lifetime, `aud` and `iss` per environment, clock skew, and how a `401` or a
  refresh interacts with `/v1/wake` and the cold start.
- **Ticket 08 (RLS)** is unchanged, still behind 06. The identity source is
  `users.id` through the mirror.
- **Ticket 11 (account deletion)** is unblocked. Deletion follows step 3 above,
  and the FK cascade from `users` does the in-database part.
- **Ticket 16 (email)** is unblocked, with two codepaths by force. What is left
  is the staging mail Kinde sends outside the allowlist.
- **The client** gets its sign-in surface (a redirect to `auth.<domain>`) and its
  SDK. It raises its own ticket from there.
- **Nothing was provisioned.** No Kinde business exists yet.
