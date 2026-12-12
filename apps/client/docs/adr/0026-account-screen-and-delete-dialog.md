# ADR 0026 — The account screen, the delete dialog, and where sign-in sits

Status: Accepted
Date: 2026-11-14
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/40-account-screen-and-delete-dialog.md`
Prototype: branch `prototype/account-screen`, `/prototype/account`, variant C
Related: ADR 0009 §12 (the shell header and menu), ADR 0010 (the upload prompt,
the permanent warning, sign-out), ADR 0017 §5 ("Export everything" is one file
per save), ADR 0025 (the `session` export); server ADRs 0018 (the deletion
contract) and 0019 (the account-management surface)

## Context

Server ADR 0019 sent the account screens here. It fixed three actions (sign
out, delete account, Change password) and their calls. Server ADR 0018 fixed
`DELETE /v1/account` with `{"confirm": "delete-account"}`: there is no
re-authentication, so the only friction is a typed confirmation in our dialog,
and export is offered without being required. ADR 0009 §12 put sign-in and
sign-up in the save/account menu, and ADR 0010 left a declined user a
permanent "only in this browser" warning. What was left was placement and
interaction. Per-screen visual layout stays build work.

A throwaway prototype built three variants. **A** put everything behind the
menu, with one `/account` screen holding the saves and a modal delete in two
steps. **B** had an account chip in the header, separate screens, and a delete
page. **C** had an account button, one account card, and a single delete
dialog with export folded in. The author chose C.

## Decision

### 1. Routes

`/account` and `/saves` are **separate account routes**. `/account` is reached
from the header's account button. `/saves` is reached from the save/account
menu. Neither renders while the status isn't `signed-in`.

### 2. The header's account button

The header has a round account button after the save/account menu, on every
screen route. It follows `session.status` (ADR 0025 §2):

- **`restoring`**: a neutral placeholder circle that does nothing (ADR 0025 §5).
  It never shows "sign in" and then flips.
- **`unavailable`**: an inert circle. Its tooltip and accessible name read
  "Accounts aren't available on this site".
- **`signed-out`**: an outlined button labelled "Sign in". It opens a small
  panel: "You're not signed in", one sentence on what an account adds
  (durability, up to 3 saves, any browser), then **Create an account**
  (primary, `session.signUp`) and **I have an account** (`session.signIn`).
- **`signed-in`**: the email's initial. It **goes straight to `/account`**,
  with no popover.

### 3. Other sign-in entry points in local mode

- The save/account menu keeps ADR 0009 §12's entry. Signed out, it reads
  **"Sign in / sign up"** and goes to `session.signIn`. Kinde's page links to
  sign-up.
- The no-save screen (`empty`) carries "Sign in to open a save from your
  account".
- There is **no banner or bar for a signed-out local user**. ADR 0010's
  warning belongs to account mode, and §2's button is always visible.

### 4. The declined user's warning

ADR 0010's permanent warning renders as a **sticky bottom bar** on every screen
route: "This save exists only in this browser." with an **Upload** action. It
can't be dismissed, and it waits for `signed-in` (ADR 0025 §5). Upload stays in
the menu too (ADR 0010).

### 5. The account screen

One card: the email, then three rows:

- **Change password**
- **Sign out**: ADR 0025 §8, with ADR 0010's drain and confirm.
- **Delete account**: styled as destructive.

There is nothing else: no profile, display name or sessions list (server
ADR 0019).

### 6. Change password

The row opens a small dialog **before anything is called**: "You'll leave the
planner for the sign-in page. Confirm your current password there, then choose
a new one. You'll come back here signed in." The dialog has **Continue** and
Cancel.

- **Continue** calls `POST /v1/account/password-change` through
  `session.fetch` and reads "Opening…" while the call is pending.
- On a **`204`**, redirect to Kinde with `prompt=login` (server ADR 0019), with
  `returnTo` set to `/account`.
- On a **`5xx` or timeout**, the dialog stays open and says "Couldn't start the
  change. You're still signed in — try again." Nothing about the session
  changes.

### 7. The delete dialog: one dialog, everything at once

Delete account opens **one modal dialog**, with no steps:

1. The heading reads "Delete account?", followed by "**<email>** and its N
   saves will be deleted for good."
2. A checkbox reads **"Download a copy of each save first (N files)"** and is
   **ticked by default**. That is server ADR 0018's "offer export first,
   don't require it": exporting is the default path, and unticking it is one
   deliberate click.
3. Below that: "Type **<email>** to confirm" and a text field.
4. **One button.** It is disabled until the typed text matches. Its label
   follows the state:
   - "Download and delete" when the box is ticked.
   - "Delete account" when it isn't, or after the export has finished.
   - "Downloading k of N…" while the export runs.
   - "Deleting…" while the delete is in flight.

**The typed confirmation is the account's email**, compared after trimming and
**case-insensitively**. The email is what is being deleted, and typing it is
more deliberate than a fixed word. The API body stays the fixed
`{"confirm": "delete-account"}`, because the email check is client-side
friction, not a server contract.

**The export runs inside the dialog, then the delete.** It is ADR 0017 §5's
loop: one file per save, with a per-save line under the checkbox that ticks off
as each file downloads.

- The export runs once. Retrying a failed delete doesn't export again, and the
  checkbox locks after the first run.
- **A failed export stops before anything is deleted.** The failed save is
  named, and the user can try again or untick the box.

**While busy, the dialog can't be dismissed**: Escape and Cancel are disabled.

**Failures, worded by what is known:**

- **`5xx`:** "Not deleted. Something went wrong — try again."
- **Timeout:** "Couldn't confirm. Try again; if it's already gone, we'll say
  so." A retry that gets a **`401`** means the delete landed (server ADR 0018),
  and goes to §8.

### 8. The final screen

On `204`, or on a `401` after a timeout, follow server ADR 0018's sequence:

1. Drop the in-memory account save and never turn it into a local save.
2. Clear the session as on sign-out, but skip the drain, because there is
   nothing left to write.
3. Show a full-screen message: "Your account and its data have been deleted."

If files were exported, the screen lists their names and says any of them can
be imported to keep planning in this browser. **Continue without an account**
goes to local mode at `empty`.

### 9. The session carries the email — amends ADR 0025 §2

`signed-in` now carries `{ userId, email }`. `email` comes from Kinde's ID
token claims (`getUser()` in the PKCE SDK), which needs the `email` scope.
That scope is in the SDK's default scopes, and the build must keep it. **If the
claim is missing**, then:

- the confirmation falls back to typing `delete-account`
- the account button shows a generic glyph
- the card shows "Signed in"

This is a build-time check, the same kind of check as server ADR 0019's
`prompt=login`.

## Rejected

- **One screen for saves and account (variant A).** It mixes save actions with
  account actions, and it hid sign-in behind the menu for a signed-out user.
- **Delete as its own page (variant B).** A page invites navigating away
  mid-export or mid-delete. The modal keeps the destructive flow in one place
  and makes it uncancellable while busy.
- **A stepped delete (export, then confirm).** It is a step the user has to
  click through, while a ticked box gives the same "export first" default at
  no cost.
- **Typing `delete-account` or `DELETE`.** A fixed word names the API, not the
  user's account. `DELETE` doesn't say what is being deleted.
- **A banner nudging signed-out local users to sign up.** "No planning feature
  is account-only" (ADR 0001) argues against nagging, and §2's button is
  enough.

## Consequences

- **ADR 0025 §2** is amended, as §9 records. The "needs no other session state"
  line in ADR 0025's consequences no longer holds: the screen needs `email`.
- **ADR 0009 §12** gains the account button beside the menu. The menu's
  contents are unchanged.
- **Browsers may ask to allow multiple downloads** on the second file, and a
  page can't detect a download the browser blocked. That is one reason §8's
  screen lists the file names: the user can check them against their
  downloads folder.
- **The design note** already reads true: Change password sits in the account
  settings, and deletion and export are as it states. It needs no amendment.
- The visual layout of the card, the panel and the dialog remains build work.
