# ADR 0005 — One dedicated domain: client on the apex, API on a subdomain

Status: Accepted (*via ADR 0013*, 2026-11-11)
Date: 2026-11-08
Deciders: author + session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/15-domain-layout.md`

## Context

The client and the API are separate deployments (ADR 0004), so they are
separate origins. What matters to the session is whether they are the same
**site**. `SameSite` keys off the registrable domain, not the origin.
Subdomains of one registrable domain are same-site: a `SameSite=Lax` cookie is
still sent on `fetch()`, and third-party cookie policy never applies. Two
unrelated hosts are cross-site, and that includes two default platform
hostnames such as a `run.app` API and a `*.vercel.app` client. Across sites, a
session cookie is a third-party cookie whatever either side does.

The six identity-provider studies (tickets 20–25) found that every candidate
offers a bearer-token flow that works across unrelated domains. So a shared
parent domain is **not required for correctness**. It is what keeps the
httpOnly-cookie option open. That option covers self-hosted Better Auth, or a
same-origin proxy if the client gains a server (client ticket 13). It also
removes the open Safari cross-origin question and lets the mail sender carry
the app's name.

The project had no domain. The author holds a Resend account whose one
verified sending domain belongs to an unrelated project.

## Decision

**The project registers a dedicated domain**, written `<domain>` here until its
name is chosen. Everything sits under it:

| Role             | Production         | Staging                    |
| ---------------- | ------------------ | -------------------------- |
| Client           | `<domain>` (apex)  | `staging.<domain>`         |
| API              | `api.<domain>`     | `api.staging.<domain>`     |
| Mail sender      | `mail.<domain>` (*amended by ADR 0034*: `<domain>`) | `mail.staging.<domain>`, if any (*amended by ADR 0012*: `mail.<domain>`, test recipients only) |

`www.<domain>` redirects to the apex.

### Previews: staging carries auth, per-PR previews do not

ADR 0004 already gave up per-PR previews for the API. The client keeps per-PR
previews if its host provides them, but they run in **local mode only**, with no
sign-in and no remote data. Because the app is local-first, a local-mode preview
exercises nearly all of it. The staging pair is the **only non-production
environment wired to real auth** and to a real (Neon non-prod) database, and it
is same-site end to end.

This amends the design note, which asked for previews wired to real auth. It
now reads: **staging** is wired to real auth.

### Session cookies, if any, are `__Host-` cookies

Staging and production share a registrable domain, so they are same-site with
each other. A compromised staging page could set a cookie for `.<domain>` and
shadow production's (cookie tossing). Any session cookie therefore uses the
`__Host-` prefix: host-only, `Secure`, `Path=/`, and impossible to overwrite
from a sibling subdomain. This ADR does not choose cookies over bearer tokens.
That is ticket 06's call, and this rule constrains it.

### Mail sends from a dedicated subdomain

Production mail sends from `mail.<domain>`. The sender matches the app's name,
and its reputation is isolated from the unrelated project and from any future
apex mail. The other project's verified domain is **not** reused. A cold
reputation start is accepted at transactional volume. Until a staging sender is
verified, staging sends only to Resend's test addresses.

*Amended by ADR 0012*: no staging sender is verified. Staging sends from
`mail.<domain>`, only to `@resend.dev` and `@<id>.resend.app`, and the API
enforces that allowlist.

*Amended by ADR 0034*: production mail sends from the apex, `<domain>`.
Reputation is per domain, so it stays isolated from the unrelated project. A
new mail stream gets its own sending subdomain instead.

## Alternatives rejected

- **A subdomain of a domain the author already owns.** Free, but it couples this
  app's DNS, cookie scope and possibly its mail reputation to an unrelated
  project. That is the kind of coupling ADR 0003 left Supabase to escape.
- **Two default platform hostnames.** Cross-site by construction. It forecloses
  the cookie option and every same-site benefit above, permanently.
- **Client on `app.<domain>`, apex left free.** Reserves the apex for a landing
  site this project does not have. Moving to it later is a redirect, not a
  migration.
- **Wildcard preview domains (`*.preview.<domain>`).** Keeps every preview
  same-site, but requires a client-host feature that not every free tier has, in
  exchange for account flows on previews that staging already covers.
- **Previews on the host's default hostnames, wired to real auth.** Cross-site,
  so previews would need a bearer-only session path beside production's: two
  session codepaths.

## Consequences

- **The first recurring cost in the design.** A domain registration, roughly
  $10–15 a year. Hosting stays $0 per ADRs 0003 and 0004; this is the
  deliberate exception.
- **The client host must serve a custom-domain apex** plus one more custom
  hostname for staging (client ticket 15). Wildcard preview domains are not
  required.
- **The cookie option is open, conditionally.** It holds only if Cloud Run can
  serve `api.<domain>` at $0 (ticket 28). If it cannot, the API stays on
  `run.app`, which is cross-site, and the topology falls back to bearer tokens
  despite the domain.
  *Resolved by ADR 0013*: a Cloudflare Worker serves `api.<domain>` and
  `api.staging.<domain>` from Cloud Run at $0, so the option is open and the
  `__Host-` rule stands.
- **A second Resend domain may not be free.** The author's account already
  spends its domain on another project (ticket 29). The sender decision stands
  either way; only its price is open.
  *Resolved by ADR 0012*: free, by sharing the existing team.
- **The cross-origin trigger behind the identity re-decision weakens.** If
  ticket 28 succeeds, every environment that carries real auth is same-site.
  Ticket 27 must say so explicitly rather than inherit the old framing.
- **Not done here:** choosing the name, registering it, and writing DNS records.
  Those are build work.
