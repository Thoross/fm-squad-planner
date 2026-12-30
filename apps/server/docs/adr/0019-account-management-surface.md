# ADR 0019 — The account-management surface: sign out, delete, and a password change started by our API

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/32-account-management-surface.md`
Builds on: ADR 0009 (endpoint surface and request path), ADR 0014 (Kinde, its
hosted pages on `auth.<domain>`), ADR 0015 (sign-out, 15-minute access token,
the 30-day sliding refresh token), ADR 0016 (the API's and the sweep's Kinde
Management API credentials), ADR 0017 (no application-sent mail in v1),
ADR 0018 (`DELETE /v1/account`).
**Amends ADR 0009, ADR 0016 and ADR 0018**: see *Amendments*.

## Context

Kinde's hosted pages already cover sign-up, sign-in, verification by code and
password reset. ADR 0014 left open which of the remaining account operations
would be Kinde redirects and which would be our own screens backed by our API.
Those operations are profile (display name), email change, password change,
sign out everywhere, and delete account.

The design note's v1 account lifecycle is exactly four items: email
verification, password reset, deletion and export. None of the remaining
operations is on it, and nothing in the app displays a name.

What Kinde offers, read from its docs and the Management API spec on
2026-11-13:

- **The self-serve portal** (`/account_api/v1/portal_link`, reached by
  redirect) lets a user edit **first and last name only**, plus billing and API
  keys, which this app does not use. The docs list no email change, password
  change, session list or self-deletion, and the portal's look cannot be
  customised.
- **The Management API** has `PATCH /api/v1/user` (`given_name`,
  `family_name`, `is_password_reset_requested`), and
  `PUT /api/v1/users/{id}/password`, which takes a **pre-hashed** password and
  cannot check the old one. It has identity endpoints, where an email change
  is an add-identity, set-primary, delete-old sequence **with no verification by
  Kinde**. It also has `DELETE /api/v1/users/{id}/sessions`.
- **No documented authorize parameter opens the reset flow directly.** The
  only documented trigger is `is_password_reset_requested`, which makes Kinde
  ask for a new password at the next sign-in.
- **Rate limits** are published only qualitatively (a rate limiter and a
  concurrency limiter, `429` with `RateLimit-Reset`).
- **Free includes 2,000 M2M tokens.** The pricing page does not state the
  period. Pro sells them uncapped.

## Decision

### 1. The v1 surface

| Operation | Where it lives |
|---|---|
| Sign up, sign in, verification, password reset | Kinde's hosted pages (ADR 0014) |
| Sign out | the client, through the SDK's logout (ADR 0015) |
| Delete account | our dialog → `DELETE /v1/account` (ADR 0018) |
| **Change password** | our button → `POST /v1/account/password-change` → Kinde's hosted page |
| Profile / display name | **not in v1** |
| Email change | **not in v1** |
| Sign out everywhere | **not in v1** |

**The Kinde self-serve portal is not enabled.** It would only offer name
fields that nothing reads.

**Email change is out because it would force the API to send mail.** Kinde does
not verify an address added through the Management API, so we would have to
send our own code and confirm ownership. ADR 0017 keeps the API mail-free in
v1, and this one feature is not worth breaking that.

**Sign out everywhere** is the cheap one: one endpoint, no mail. It is still
out, because it is not on the lifecycle list. When added, it would be one
endpoint calling `DELETE /api/v1/users/{id}/sessions`, with a lost device
keeping access for at most one 15-minute access token. Nothing here changes
when it is.

### 2. Change password: `POST /v1/account/password-change`

- **No body; `204` on success.** It runs through ADR 0009's request path: CORS,
  `FMSP-Wire`, then the session. It opens no database transaction.
- **The handler** calls Kinde's `PATCH /api/v1/user?id=<subject>` with
  `{"is_password_reset_requested": true}`, with a timeout of about 5 seconds.
- **If Kinde fails, the endpoint fails**: a `5xx`, which ADR 0009 already
  treats as transient, so there is no new error kind. This is the opposite of
  ADR 0018's best-effort call, on purpose: nothing local has happened, so there
  is nothing to finish later and no outbox. The client says the password change
  could not be started and stays signed in.
- **It is idempotent by nature.** Setting the flag twice does no harm, so it
  takes no batch key. A user who abandons Kinde's page keeps the flag and is
  prompted at their next sign-in, which is acceptable.
- **On `204` the client redirects to `auth.<domain>` with `prompt=login`.** The
  user proves their current password, then Kinde makes them choose a new one.
  Our code never sees either password.
  *Amended 2026-12-30 (sc-54):* Kinde doesn't ask for the current password. It
  emails a code, then asks for the new password.
- **An account with no password can't start a change.** *Added 2026-12-30
  (sc-54):* Kinde answers `400 PASSWORD_REQUEST_INVALID`, "User does not have a
  password", and the endpoint turns that into a `503` that no retry can clear.
  It happens when Kinde lets people register with an emailed code alone. Staging
  did, and now uses email and password. Production's setting hasn't been checked.

Rejected:
- **Our own password form** over `PUT …/password`. The API would handle
  plaintext, hash it itself, and could not check the old password.
- **Sign out, then "Forgot password?" on Kinde's sign-in page.** No API code,
  but clumsy, and the author chose the real flow.

### 3. Management API tokens are minted lazily and cached

Cloud Run scales to zero, so minting a Management API token at instance startup
would spend one of Free's 2,000 per cold start. **Both the API and the sweep mint
a token on their first Management API call and cache it until shortly before it
expires.** This governs ADR 0018's deletion call as well as section 2's.

### 4. Hosted self-deletion

The answer to ADR 0018 section 8's question is that Kinde documents **no
self-deletion for end users**: the portal offers none, and the portal is not
enabled. If Kinde ever adds one, ADR 0018's webhook and sweep already handle it.

## Free-plan limits that bear on this

- **Kinde branding** stays on every hosted page, including the password-change
  step. ADR 0014 accepted this. Pro removes it.
- **M2M tokens**: section 3.
- **Management API rate limits** are unpublished. The API's only interactive
  calls are deletion and password change, both rare and user-initiated; their
  abuse is covered by the map's rate-limiting item.

## Amendments

- **ADR 0009, endpoint table:** add `POST /v1/account/password-change` → `204`,
  or a transient `5xx` if Kinde fails.
- **ADR 0016:** the API's Kinde credential gains the **`update:users`** scope,
  beside `delete:users`. The sweep's credential does not. Both credentials mint
  tokens lazily (section 3). No new secret.
- **ADR 0018, section 8:** answered by section 4 above.

## Consequences

- **The shared package** gains nothing: the request has no body and the
  failure uses an existing case.
- **The client** (through its map) owns the account screen: sign out, a
  "Change password" button that calls the endpoint and then redirects with
  `prompt=login`, and ADR 0018's deletion dialog.
- **Checks when Kinde is set up**, each with its fallback:
  1. Whether `prompt=login` with the flag set really asks for the current
     password and then a new one. Fallback: the client signs out (ADR 0015)
     before redirecting, so the flag takes effect at a fresh sign-in.
  2. Whether setting the flag ends existing sessions. Either way is
     acceptable; it only changes what the client expects on return.
  3. The period of Free's 2,000 M2M tokens.

  *Results, 2026-12-30 (sc-54), on staging:*
  1. `prompt=login` with the flag set asks for the email, an emailed code and a new
     password, even with a live session. The user returns signed in, so the
     fallback isn't needed.
  2. Setting the flag doesn't end existing sessions. The access token and the token
     refresh both kept working.
  3. Not checked.
- **Tests:** the handler sends exactly the flag to Kinde for the caller's
  subject, returns `204` on Kinde's success, and fails without a `2xx` on a
  Kinde error or timeout.
- **Nothing was provisioned.**
