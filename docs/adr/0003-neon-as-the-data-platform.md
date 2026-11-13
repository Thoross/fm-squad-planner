# ADR 0003 — Neon, not Supabase, as the data platform

Status: Accepted; identity half superseded by ADR 0014
Date: 2026-11-07
Deciders: author + session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/01-provision-supabase.md` (superseded)

## Context

Ticket 01 provisioned a Supabase project and, in doing so, surfaced three free-plan
facts that together make the platform unusable for this project:

- **Two active projects per organisation, and the quota is already full.** The
  non-prod project plus an unrelated `Game Olympics Prod` occupy both slots, so a
  production project for this app cannot be created on the free plan at all.
- **Free projects pause after a 7-day low-activity window** and need a dashboard
  restore. The design note's "cold sign-in slowness is acceptable" understates
  this: an idle project is not slow, it is down.
- **Billing and usage quotas are per organisation and cannot be mixed within
  one.** Egress, MAU and storage allowances are summed across every project in
  the org, so this app's traffic and an unrelated app's traffic draw on one
  allowance and exceeding it restricts both.

The third is the decisive one. The first two are tier limits that money fixes;
the third is a structural coupling between two projects that have nothing to do
with each other, and no amount of free-tier generosity removes it.

The timing is favourable. Nothing is built — the repo has no `src/`. Of the
Supabase-specific work, only tickets 01, 02 and 03 are resolved, and tickets 06
(cross-origin session model), 08 (RLS policies) and 16 (email integration shape)
— precisely the ones whose answers would be written in Supabase's idiom — are
still open.

## Decision

**Neon, on the free plan, with Managed Better Auth for identity.**

### Why Neon clears the constraint rather than raising it

The free plan allows **100 projects**, 10 branches each, 1 GB of storage per
project (20 GB in total) and 100 CU-hours per project per month. Prod and
non-prod both fit, free, with 97 slots spare. Scale-to-zero after 5 minutes is
mandatory and cannot be disabled, but a suspended compute resumes on connection —
a cold-start latency cost, not the manual-restore cliff Supabase's pause is.

The author already holds a Neon organisation on the free plan, carrying one
unrelated project in `aws-us-west-2`. Identifiers are deliberately not recorded
here — see the ticket for them.

### Managed Better Auth keeps the user record inside Postgres

> **Superseded by ADR 0014 (2026-11-11).** Identity moved to Kinde, with users
> mirrored into Postgres. Managed Better Auth's session lives on Neon's auth
> host, which stays cross-site to our apex even under ADR 0005's same-site
> layout. Neon remains the database. This section is kept as the record of why
> it was chosen.

Managed Better Auth (formerly Neon Auth) is GA and included on the free plan to
60,000 MAU per project, with the Data API and Realtime carrying no separate
charge. It stores users, sessions and OAuth configuration in a `neon_auth`
schema **in this project's own database**, and gives each database branch an
isolated auth environment.

That property is load-bearing, not incidental. ADRs 0001 and 0002 make the user
record a foreign-key target with `on delete cascade`, and ticket 11 (the account
deletion cascade) leans on it. Any identity provider that holds users outside
Postgres turns that cascade from a foreign key into application code that must
be written and tested. Neon's shape preserves the decision already made.

### The Data API, PostgREST and `pg_session_jwt` are not adopted

The client talks to the API, never to Postgres. Row-level security is therefore
defence-in-depth rather than the primary guard, so none of the browser-to-Postgres
machinery is needed — which is useful, because that is where Neon's reported rough
edges currently are (an open Data API JWT-claims bug and a `pg_session_jwt`
grant-path issue). This project uses the boring part of Neon: Postgres over a
pooled connection string.

## Alternatives considered

- **Supabase Pro, $25/mo.** Removes the pausing and the project cap with zero
  rework, and the ES256 signing-key migration from ticket 01 would be preserved.
  Rejected because it does not remove the org-wide quota and billing coupling —
  the actual dealbreaker — and it bills an unrelated project along with this one.
- **GCP Cloud SQL.** Best-integrated option for a Cloud Run API (see ADR 0004),
  managed backups and PITR. Rejected on cost and on what it gives back: ~$9.40/mo
  for the smallest correctly-configured instance, no scale-to-zero, no SLA at
  that machine type by Google's own documentation, no branching, and no bundled
  auth — which would turn ticket 16 from configuration into build work.
- **Self-hosted Postgres on GCP's always-free `e2-micro`.** Genuinely free and
  preserves the schema, but makes the author the DBA — patching, major-version
  upgrades, backups, pooling — on 1 GB of RAM with no SLA, and caps outbound
  transfer at 1 GB/month.
- **Firestore.** The only database product in GCP's no-end-date free tier.
  Rejected outright: the domain model depends on an exclusion constraint for
  season overlap, composite foreign keys pinning `user_id` to the parent's owner,
  set-membership tables and cascading deletes. Firestore has none of these, and
  adopting it would reopen ADRs 0001 and 0002 in full.

## Consequences

- **Tickets 01, 02 and 03 are superseded.** The ES256/JWKS migration, the
  `sb_publishable_` key-name migration, the cross-origin Supabase auth research
  and the Resend-with-Supabase-Auth research all describe a platform no longer in
  use. The findings files stay in `docs/research/` as a record; they are no
  longer current.
- **Tickets 06, 08 and 16 are reframed, not merely reopened.** 06's bearer-token
  question survives in form but not in detail. 08 keeps both policy shapes
  (owner-scoped for user data, read-only for the six reference tables) but the
  predicate's source of identity changes. 16 loses the "Supabase as SMTP sender"
  half of its two-codepaths choice entirely — Managed Better Auth's email path
  needs its own research.
- **ADRs 0001 and 0002 survive with one rename.** The DDL is plain Postgres and
  was never applied — no `supabase/migrations/`, no DDL run against
  `flgdmhcsvahosifkfopg`. Their only coupling is three references to
  `auth.users`, which become the `neon_auth` user table. The schemas themselves,
  and the glossary, are untouched.
- **A Neon project must be provisioned**, and the region chosen with ADR 0004's
  compute in mind. `aws-us-west-2` (Oregon) is the working assumption because it
  shares a metro with GCP's `us-west1`.
- **No Supabase project is deleted yet.** `flgdmhcsvahosifkfopg` stays until a
  Neon project has demonstrably replaced it; deleting it is a separate,
  deliberate act.
- **Two figures behind this decision are not independently verified** — Managed
  Better Auth's Resend/email path and its free-tier MAU limit come from
  secondary sources. `Server Issues/server-half/issues/17-gcp-and-neon-cost-verification.md`
  verifies them. This ADR does not wait on it: the constraint that forced the
  move is verified and recorded in ticket 01's own answer.

## Amended by

- **ADR 0024 (deploy path, secrets and spend cap)**: two of ticket 17's
  corrections. The `e2-micro` alternative is not "genuinely free" (its external
  IPv4 address is about $3.65 a month; the rejection stands). Neon's 5 GB of
  public transfer per project per month suspends the compute when exhausted, a
  downtime risk that will not bind at this scale.
