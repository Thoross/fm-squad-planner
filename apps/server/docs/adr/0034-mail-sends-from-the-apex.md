# ADR 0034 — Mail sends from the apex, not `mail.<domain>`

Status: Proposed
Date: 2026-11-18
Deciders: author + implementation session
Ticket: `Infra Issues/v1/issues/11-resend-sending-domain.md`
Builds on: ADR 0005 (domain layout), ADR 0012 (shared Resend team), ADR 0017
(Kinde sends all v1 mail), ADR 0028 (infrastructure as code).
**Amends ADR 0005, ADR 0012, ADR 0017 and ADR 0028**: see *Amendments*.

## Context

ADR 0005 sends mail from `mail.<domain>`, so that the sender's reputation is
isolated "from the unrelated project and from any future apex mail". ADRs 0012,
0017 and 0028 inherit that subdomain.

When infra ticket 11 was done, the author added the apex, `<domain>`, to the
shared Resend team instead, and added Resend's DNS records to the Cloudflare
zone by hand. Resend verified the domain. Its records do not sit on the apex
itself. They are:

| Name                          | Type  | Purpose                                        |
| ----------------------------- | ----- | ---------------------------------------------- |
| `send.<domain>`               | CNAME | Resend's return path. It carries Resend's MX and SPF |
| `resend._domainkey.<domain>`  | TXT   | DKIM public key                                |

The isolation ADR 0005 wanted has two halves, and they are worth different
amounts now:

- **From the unrelated project.** Resend tracks reputation per domain, so the
  apex is as separate from that project's domain as `mail.<domain>` would be.
  This half holds either way.
- **From future apex mail.** In v1 the only mail this app sends is Kinde
  production's auth codes (ADR 0017). There is no other stream, from the apex
  or anywhere else, for the auth mail to be isolated from.

## Decision

### The apex is the sending domain

- Kinde production sends auth mail from an address on `<domain>`, such as
  `FM Squad Planner <no-reply@<domain>>`.
- The Resend key Kinde holds is a **sending-only key restricted to
  `<domain>`**. Everything else in ADR 0017 about that key stands.
- `<domain>` takes the slot in the shared Resend team that `mail.<domain>` was
  to take. ADR 0012's slot count and Pro-move triggers are unchanged.
- Staging is unchanged. Its auth mail comes from Kinde's own sender and never
  touches `<domain>` or the shared team (ADR 0017).

### A new mail stream gets its own subdomain

The isolation given up here is recovered by putting the **next** stream, not
the auth mail, on a subdomain. Before anything else sends from this domain
(application mail through Resend's API under ADR 0017's recorded shape, a
newsletter, or another provider), it is given a sending subdomain of its own,
such as `news.<domain>`, unless that ticket argues otherwise. The auth mail
stays on the apex.

### OpenTofu takes the hand-added records over

The zone belongs to OpenTofu (ADR 0028), so the two records are **imported**
into `shared/` rather than created, following the zone's own takeover: an
`import` block per record, kept permanently so a rebuild from empty state
imports again. The DMARC record OpenTofu creates at `_dmarc.<domain>` now
covers mail sent from the apex directly.

## Alternatives rejected

- **Go back to `mail.<domain>`.** It keeps the documents as they are and
  isolates the auth mail from any future apex mail. But no such mail exists
  in v1. Switching means removing the verified domain, deleting its records,
  adding `mail.<domain>` and verifying again. The isolation it buys can be had
  later, by giving the new stream its own subdomain.
- **Delete the hand-added records and let OpenTofu create them.** Simpler code,
  with no permanent import blocks or record-ID inputs. Rejected by the author in
  favour of taking over the records Resend has already verified, untouched.

## Amendments

- **ADR 0005, the domain table.** The production mail sender is `<domain>`, not
  `mail.<domain>`.
- **ADR 0005, "Mail sends from a dedicated subdomain".** Production mail sends
  from the apex. Isolation from the unrelated project holds, since reputation is
  per domain. Isolation from future apex mail is replaced by this ADR's rule
  that a new stream gets its own subdomain.
- **ADR 0012, "Share the existing team at $0".** `<domain>`, not
  `mail.<domain>`, is added to the existing team.
- **ADR 0017, "Production: Kinde over Resend SMTP".** The sender address is on
  `<domain>`, and the key is restricted to `<domain>`.
- **ADR 0028, the `shared/` row.** Resend's records are `send.<domain>` and
  `resend._domainkey.<domain>`, imported rather than created.

## Consequences

- **The auth mail's reputation is the apex's.** A stream that ignores the rule
  above and sends from `<domain>` directly shares it, and a bad run there could
  stop sign-up and password-reset codes arriving.
- **DMARC at `_dmarc.<domain>` governs the auth mail directly.** Tightening it
  from `p=none` to `quarantine` or `reject` applies to every sender on the
  apex, and to subdomains without their own record unless `sp=` says otherwise.
- **Receiving mail at the apex is unaffected.** Resend's MX and SPF sit on
  `send.<domain>`, so a future inbox such as `support@<domain>` can set the
  apex's own MX and SPF without touching them.
- **Infra tickets 11, 12 and 13 already follow this ADR.** Ticket 12 imports the
  two records, and ticket 13 restricts the key and sets the sender to
  `<domain>`.
