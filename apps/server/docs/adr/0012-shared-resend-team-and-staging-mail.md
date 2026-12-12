# ADR 0012 — Mail shares the existing Resend team, and staging has no sender of its own

Status: Accepted
Date: 2026-11-10
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/30-resend-team-sharing.md`
Builds on: ADR 0005 (domain layout), and the findings in
`docs/research/resend-domain-limits.md` (ticket 29).
**Amends ADR 0005**: see *Amendments*.

## Context

ADR 0005 sends production mail from `mail.<domain>` and left staging's sender
open. Ticket 29 found that Resend's free plan allows **3 verified domains per
team**, that each sending subdomain takes its own slot, that a second team needs
Pro at $20/month, and that a second free account to get more quota is what the
Acceptable Use Policy forbids. The author's existing team already holds one
domain, belonging to an unrelated project.

Everything Resend scopes per team would therefore be shared at $0: the
100/day and 3,000/month quota, the rate limit, the suppression list, the
dashboard, and the bounce- and spam-rate enforcement that can pause sending.
Sender **reputation** is per domain and stays separate.

ADR 0003 left Supabase over org-wide quota coupling, so this needed arguing
rather than assuming. The difference is in kind. Supabase's coupling stopped the
project existing: the project quota was full, so prod could not be created
without taking the org to Pro. Resend's coupling is a **shared risk** with a
cheap exit: everything fits today, and leaving later means re-verifying DNS in
a new team and rotating one API key.

## Decision

### Share the existing team at $0

`mail.<domain>` is added to the existing Resend team. That uses 2 of the 3 free
domain slots, leaving one spare.

*Amended by ADR 0034*: `<domain>` (the apex), not `mail.<domain>`, takes the
slot.

**Move to Pro ($20/month, its own team) when any of these happens:**

- Resend sends a pause, warning or enforcement notice to the team, about either
  project.
- Either project's sending approaches the shared 100/day cap.
- Anyone other than the author relies on this app (the same trigger as ADR
  0011).
- A further sending domain is needed and the spare slot is already taken.

### Staging sends from the production domain, to test recipients only

**No `mail.staging.<domain>` is verified.** Staging sends from `mail.<domain>`,
and only to Resend's test addresses (`@resend.dev`) and to receiving addresses
under `<id>.resend.app`. A staging flow that needs a verification or reset link
reads it back through Resend's Retrieve Email or Receiving API. No human inbox
receives staging mail.

### The staging recipient allowlist is enforced in the API

Nothing in Resend stops a staging key sending from `mail.<domain>` to a real
address. Such a send would count against the shared cap, and a bad address
would bounce against production's domain. So the API's mail path, in staging
only, **refuses any recipient outside `@resend.dev` and `@<id>.resend.app`**
before calling Resend, and logs the refusal. Production has no allowlist.

## Alternatives rejected

- **Pay $20/month for a separate team now.** It buys isolation the app does not
  yet need, and breaks the $0 held by ADRs 0003 and 0004. It stays the planned
  next step, behind the triggers above.
- **A second free Resend account.** Getting more domain slots and a separate
  quota without paying is the circumvention the Acceptable Use Policy names.
- **Verify `mail.staging.<domain>`.** Real staging inboxes and separate
  staging reputation, at the price of the last free slot. Rejected because
  staging's auth flows can be exercised against test recipients with the link
  read back through the API, and the spare slot is worth more.
- **No verified sender for staging at all** (ADR 0005's wording). Ticket 29
  found the shared `resend.dev` sender may be able to reach only the account
  owner's address, so staging could not reliably send even to test addresses.
- **Convention instead of an allowlist.** A staging sign-up typed with a real or
  mistyped address would send real mail from production's domain, with nothing
  to stop it.

## Amendments

- **ADR 0005, the domain table.** Staging's mail sender is `mail.<domain>`
  (test recipients only), not `mail.staging.<domain>`.
- **ADR 0005, "Mail sends from a dedicated subdomain".** "Until a staging
  sender is verified, staging sends only to Resend's test addresses" becomes:
  staging sends from `mail.<domain>`, only to `@resend.dev` and
  `@<id>.resend.app`, enforced by the API.
- **ADR 0005, consequence "A second Resend domain may not be free".** Resolved:
  free, by sharing the existing team.

## Consequences

- **A pause on the shared team stops auth mail for this app**: no sign-up
  verification and no password reset until it lifts. This is accepted at
  current scale and is the first trigger above.
- **Staging mail shares production's sending domain.** Test-address sends are
  designed not to damage reputation, and the allowlist keeps everything else
  out.
- **The allowlist only covers mail our code sends.** If the identity provider
  (ticket 27) sends its own auth mail through Resend SMTP, our API never sees
  those sends, so the guard has to live in that provider's configuration, or
  staging auth mail goes unguarded. Ticket 16 (the email integration shape)
  must account for this.
- **Staging's end-to-end auth tests read links back from Resend's API**, so
  staging needs a Resend key that can retrieve sent or received mail.
- **Not done here:** adding the domain, writing DNS records, creating keys.
  Those are build work.
