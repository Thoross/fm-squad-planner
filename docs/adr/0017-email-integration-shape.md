# ADR 0017 — Kinde sends all v1 mail, and staging's Kinde keeps its own sender

Status: Accepted
Date: 2026-11-11
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Server Issues/server-half/issues/16-email-integration-shape.md`
Builds on: ADR 0012 (shared Resend team, staging mail), ADR 0014 (Kinde).
**Amends ADR 0012 and ADR 0014**: see *Amendments*.

## Context

The ticket was opened as "one codepath or two", meaning the identity provider's
sender versus the application sending mail through Resend's API. ADR 0014
settled most of that. Kinde sends sign-up, sign-in and reset **codes** from our
domain through Resend SMTP, and anything the application sends goes through
Resend's API. That made it two codepaths by force, on the assumption that the
application sends something.

That assumption was never tested. The design note's lifecycle needs four
things: verification, reset, deletion and export. A sender is required only for
the first two, and Kinde covers both. Deletion and export need an application
path *only if* they send mail. Neither has to: ADR 0009 already makes the client
serialise a save for export, and a deletion can be confirmed on screen.

ADR 0014 also left one gap open. ADR 0012's staging allowlist lives in the
API's mail path, but Kinde's auth mail never passes through the API.

## Decision

### The application sends no mail in v1

- **No application-side mail path is built in v1.** Export is a download in the
  browser. A deletion is confirmed on screen, with no confirmation email.
- **The API holds no Resend key.** This adds nothing to the six-version Secret
  Manager budget (ticket 17).
- Kinde's auth mail is therefore **the only mail this app sends** in v1.

### Production: Kinde over Resend SMTP, with default templates

- Kinde's **production** environment uses Resend as its custom SMTP sender,
  from an address on `mail.<domain>`, as ADR 0014 says. The Resend key Kinde
  holds is a **sending-only key restricted to `mail.<domain>`**. It lives in
  Kinde's configuration, not in Secret Manager.
  *Amended by ADR 0034*: the address and the key's restriction are on
  `<domain>` (the apex), not `mail.<domain>`.
- **Kinde's default email templates are kept.** Only the sender name and address
  are set. With no custom wording there is nothing to version, so nothing can
  drift between the dashboard and the repo. Revisit when the app moves to Kinde
  Pro, since that removes Kinde's branding.

### Staging and local dev: Kinde's own sender

- Kinde's **development** environment, which serves staging and local dev
  (ADR 0014), **keeps Kinde's default `@kinde.com` sender. It has no Resend
  SMTP.**
- Staging's auth mail therefore **never uses `mail.<domain>` or the shared
  Resend team**. A real or mistyped address typed into staging gets a Kinde
  code from Kinde's domain. That costs nothing against our cap, our
  suppression list or our domain's reputation. So ADR 0012's allowlist has
  nothing to guard here, and the gap ADR 0014 left is closed by design rather
  than by a guard.
- **Staging's end-to-end auth tests sign up with `<id>.resend.app` addresses**
  and read the code back through Resend's Receiving API. Inbound mail is
  received whoever sent it. `@resend.dev` addresses are **not usable** for
  this, because they mean something only on a send that starts in Resend.
- The key that reads received mail belongs to the **test runner, not the API**.
  It lives in CI's secret store, not in Secret Manager.

### The shape the first application mail must take

Nothing here is built in v1. It is recorded so that the first ticket to need
application mail builds to it instead of deciding again:

- **One mail module in the API.** It is the only caller of Resend's API.
- **ADR 0012's staging allowlist lives in that module**, and is enforced
  before every send.
- **Templates live in the repo**, next to that module.
- **Locally, sends are logged and not delivered.** Local dev never holds a
  Resend key.
- **A send happens after the transaction commits**, so a failed send never
  rolls back a write. Whether a failed send is retried is that ticket's call.
- **Adding it adds one Secret Manager version per environment** (a
  sending-only key), and must be weighed against the six-version budget then.

## Alternatives rejected

- **App-sent deletion confirmation in v1.** It would need the user's address
  captured from Kinde before the identity is deleted, because the `users`
  mirror stores none (ADR 0014). It would also need a Resend key in the API.
  All of that buys one email.
- **Emailing the export.** An attachment (about 40 MB after base64) or a signed
  download URL both need an application mail path and somewhere to keep the
  export. A browser download needs neither.
- **Resend SMTP for staging, unguarded.** This is the most realistic option. But
  any address typed into staging would get real mail from production's domain,
  counted against the cap shared with an unrelated project, and bounces would
  land on production's reputation.
- **Resend SMTP for staging, with self sign-up closed.** This turns the guard
  into "who can create a user". Whether Kinde can close sign-up for each
  environment separately is unverified, and this option is more ceremony than
  keeping Kinde's sender.
- **Custom templates, mirrored in the repo or kept in the dashboard only.** A
  dashboard copy that a human syncs by hand drifts from the repo copy, and a
  dashboard-only copy is not version-controlled at all. Default wording is
  enough for v1.

## Amendments

- **ADR 0012, "The staging recipient allowlist is enforced in the API".** The
  rule holds, but it guards nothing in v1, because the API sends no mail.
  Staging's auth mail comes from Kinde's own sender instead.
- **ADR 0012, "Staging sends from the production domain, to test recipients
  only".** That applies only to application mail. Staging's auth mail does not
  use `mail.<domain>`. Staging tests read codes, not links, and only from
  `<id>.resend.app` addresses.
- **ADR 0012, consequence "A pause on the shared team stops auth mail for this
  app".** This now applies to **production only**. Staging's auth mail does not
  depend on Resend.
- **ADR 0014, *Email*.** "Ticket 16 has two codepaths by force" is narrowed.
  There is one codepath in v1 (Kinde over Resend SMTP in production, and Kinde's
  own sender in development). The application path's shape is recorded but not
  built.

## Consequences

- **Production is the only environment that tests Resend SMTP.** A misconfigured
  sender or unverified DNS first shows up when production sign-up is set up.
  Mitigation, as part of the build: once the SMTP sender is configured in Kinde
  production, sign up end to end against a `<id>.resend.app` address before
  launch.
- **Kinde's shared sender has no documented rate limit.** If staging test runs
  hit one, the fallback is the unguarded Resend option above, accepted
  explicitly.
- **The other auth tickets are unaffected.** Verification by code (ADR 0014)
  and the `403 unverified` rule (ADR 0010) are unchanged.
- **Ticket 11 (the deletion cascade) sends no mail.** **The data-export path**
  (map fog) is a browser download. An every-save export is a client loop or a
  new route, but never an email.
- **Not done here:** configuring Kinde's sender, creating the restricted Resend
  key, verifying `mail.<domain>`, and setting up staging's receiving address.
  Those are build work.
