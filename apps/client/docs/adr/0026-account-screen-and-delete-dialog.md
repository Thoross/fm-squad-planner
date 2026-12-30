# ADR 0026 — The account screen, the delete dialog, and where sign-in sits

Status: Accepted
Date: 2026-11-14
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/40-account-screen-and-delete-dialog.md`
Prototype: branch `prototype/account-screen`, `/prototype/account`, variant C;
for §5's layout, branch `prototype/account-page`, `/prototype/account`, variant C
Related: ADR 0009 §12 (the shell header and menu), ADR 0010 (the upload prompt,
the permanent warning, sign-out), ADR 0017 §5 ("Export everything" is one file
per save), ADR 0025 (the `session` export); server ADRs 0018 (the deletion
contract) and 0019 (the account-management surface)

> **Amended 2026-12-21:** §§1, 5, 6, 7 and 8 gained the cases they left open:
> a signed-out visit, the password-change limit and return, unsent edits
> before an export, the dialog's saves list, a stop after the downloads, and a
> save that is only in this browser. The amendments are marked in place.
>
> **Amended 2026-12-29, planning sc-54:** §6 says how a finished password change
> is recognised and what happens to unsent edits. §7 no longer says "Not deleted"
> on a `5xx`. §8 says which `401` means the delete landed, and puts Kinde's logout
> after the final screen.
>
> **Amended 2026-12-29, laying out the screen for sc-54:** §5 moves Delete account
> out of the card and says how the screen is laid out.
>
> **Amended 2026-12-30, building sc-54:** §2 adds a header for when no save is
> open. §§5, 6 and 7 take the wording Figma settled, and §§6 and 7 what the two
> calls do about time, an old client and a refused token. §8 says why the logout
> didn't return to the planner, and what happens when it can't start.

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

*Amended 2026-12-21.* What a visit does instead follows `session.status`:

- **`restoring`**: a neutral placeholder card, never "not signed in".
- **`signed-out`**: straight to `session.signIn`, with `returnTo` set to the
  route. The redirect replaces the history entry, so Back from the sign-in page
  doesn't bounce the user forward again. If the return fails, the user goes to
  `/`, not back here (ADR 0025 §3).
  *Amended 2026-12-27 (sc-53):* a session that ends by itself while the user is
  on the page doesn't redirect, even with no save open. The page says "Your
  session has ended" and offers **Sign in again** or the planner.
- **`unavailable`**, and an unreachable auth host: as ADR 0025 §5.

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

*Amended 2026-12-30 (sc-54):* with no save open there is no club, nav or save
menu to show, so `/new`, and the account routes while signed in, get a **minimal
header**: the app's name, the theme switch and this button. Before, a signed-in
user with no save had no way to `/account`.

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

*Amended 2026-12-21:* under the email, one quiet line reads "Your email can't be
changed." It doesn't say "yet", because no email change is planned.

There is nothing else: no profile, display name or sessions list (server
ADR 0019).

*Amended 2026-12-29 (sc-54):* the screen is a narrow, centred panel. This
replaces the one card with three rows.

- **The panel leads with who is signed in**: a round avatar holding the email's
  initial, the email, and "Your email can't be changed." With no email claim, the
  avatar shows the account button's generic glyph (§9).
- **Change password** and **Sign out** follow, each a row that is one button
  across its whole width.
- **Delete account** is a destructive button below the panel, not a row in it.

The author chose it over one card with a button at the end of each row, and over
titled sections like Settings.

*Amended 2026-12-30 (sc-54), from the Figma review:*

- The labels that open a dialog end in "…": **Change password…** and **Delete
  account…**. The rows have no icons and no chevron.
- Under Delete account: "Deletes your account and every save in it."
- When the session has ended, `/account` says "Sign in again to see your account."
  `/saves` still says "your saves".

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

*Amended 2026-12-21:*

- **The dialog also warns about stopping partway**: "If you stop partway, you'll
  be asked to choose a new password next time you sign in." The flag server
  ADR 0019 sets outlives an abandoned change.
- **On a `429`** (`reason: password_change`), the dialog stays open and says
  "You've started too many password changes. Try again later." It gives no
  time. Continue is disabled until the dialog is reopened.
- **On a completed return**, `/account` shows "Password changed." once. It needs
  a successful callback from a sign-in that Change password started, so a
  refresh or Back never shows it. It rests on server ADR 0019's `prompt=login`
  check: if Kinde doesn't ask for the new password during that sign-in, the
  message is dropped.

*Amended 2026-12-29 (sc-54):*

- **`/account` knows the change by a one-time marker** in `sessionStorage`
  (ADR 0025 §3).
- **Unsent edits are lost.** Continue doesn't send them before it leaves.

*Amended 2026-12-30 (sc-54), after running the flow on staging:*

- **Kinde emails a code instead of asking for the current password.** The steps
  are email, emailed code, new password. The dialog now reads: "You'll leave the
  planner for the sign-in page. Enter the code we email you there, then choose a
  new password. You'll come back here signed in."
- **"Password changed." stays.** The user comes back through `/auth/callback`
  signed in, with the new password set.
- **The call took 517 and 653 ms**, on a warm stack. A cold one wasn't measured.

*Amended 2026-12-30 (sc-54), building it:*

- The dialog's title is "Change your password?"
- **With unsent edits it warns**: "N changes haven't been saved. They'll be lost if
  you continue." With none, there is no warning.
- **This call and the delete each give up after 20 s**, with no automatic retry.
  The figure is provisional, until a cold stack is measured. It is one constant,
  `ACCOUNT_TIMEOUT_MS`.
- **On a `426`**, either call raises the app's own out-of-date overlay. Trying again
  could never work.
- A `429` for any other reason is worded as a `5xx` is.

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
   - "Download copies" when the box is ticked. *Amended 2026-12-21, from
     "Download and delete":* that click only downloads (see the stop below), so
     it is the default button, not the destructive one. So are "Saving your
     changes…" and "Downloading k of N…".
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

**The delete stops after the downloads** (*amended 2026-12-21; this replaces
"the export, then the delete" running from one click*). A page can't detect a
download the browser blocked, and the delete can't be undone. So when the export
finishes, nothing is deleted yet:

- The dialog lists the file names and says "Check your downloads folder. Make
  sure all N files are there before you delete. Your browser can block one
  without telling us."
- **Download again** repeats the export. This is the one exception to "the export
  runs once".
- The button now reads "Delete account", in the destructive style, and a second
  click deletes.

With the box unticked, or with nothing to download, one click still deletes.

**The saves list loads when the dialog opens** (*amended 2026-12-21*). The card
itself needs only the email, so it never waits for it.

- **Loading:** "Loading your saves…" stands in for the count and the checkbox,
  with the "Waking up the server" line after 1.5 s. The button is disabled.
- **Couldn't load:** "Couldn't load your saves. Nothing has been deleted.", with
  Retry and Cancel. The delete stays blocked, because the dialog can't say what
  would be lost.
- **No saves:** the text is "**<email>** will be deleted for good." and there is
  no download checkbox, unless the browser-only save below is ticked.

**Unsent edits are sent before the export** (*amended 2026-12-21*). With the
download box ticked, the queue drains first under "Saving your changes…"
(ADR 0010 §6). If it can't drain, nothing is downloaded or deleted: "Not
deleted. N changes haven't been saved, so your download would be missing them."
The user can try again or untick the box. With the box unticked there is no
drain.

**A save that is only in this browser gets its own checkbox** (*amended
2026-12-21*): "Also delete the save that's only in this browser", with its club
and season. It shows only when there is one, and is **unticked by default**. The
save count in the heading covers account saves only. When it is ticked:

- the save joins the downloads and their file count
- it is deleted only after the account delete is confirmed, so a failed or
  unconfirmed account delete leaves it untouched

**While busy, the dialog can't be dismissed**: Escape and Cancel are disabled.

**Failures, worded by what is known:**

- **`5xx` or timeout:** "Couldn't confirm. Try again; if it's already gone, we'll
  say so." A retry that gets a **`401`** means the delete landed (server
  ADR 0018), and goes to §8.

*Amended 2026-12-29 (sc-54):* a `5xx` used to say "Not deleted. Something went
wrong — try again." The API's own `5xx` does mean nothing changed (server
ADR 0018 §3), but one from in front of it can hide a delete that landed, and the
client can't tell them apart.

*Amended 2026-12-30 (sc-54):*

- **A `4xx` other than a `401`** changed nothing, so it says "Not deleted. Something
  went wrong. Try again later."
- **A `401` on the first try is a no**, even if no new token can then be fetched to
  ask again. It doesn't count as a try that may have landed, so a later `401` isn't
  read as "already gone" because of it.
- **After an unclear answer, a `401` to any call means the account is gone**, not only
  one to the retry. Loading the saves again, or coming back to the window, can be
  what finds out, and either shows §8's screen instead of *You've been signed out*.
  The save in this browser is deleted only if its box was ticked when *Delete
  account* was last clicked, and not unticked since.
- **When the account refuses the edits**, the count is lost with them, so the dialog
  says "Some changes haven't been saved".
- **A save deleted elsewhere during the export** drops off the list, since there is
  nothing left to copy.

### 8. The final screen

On `204`, or on a `401` after a timeout or a `5xx`, follow server ADR 0018's
sequence:

1. Drop the in-memory account save and never turn it into a local save. Remove
   the deleted user's `pending-writes` too (ADR 0025 §4).
2. Clear the signed-in hint and the session's state as on sign-out, but skip the
   drain, because there is nothing left to write. Don't redirect yet.
3. Show a full-screen message: "Your account and its data have been deleted."
4. Go through Kinde's logout when the user leaves that screen by its button.

*Amended 2026-12-29 (sc-54):*

- **The logout comes last.** Before the delete, it would drop the token the
  delete needs. Straight after it, the redirect would remove the final screen.
- **Continue without an account** and **Back to your save**, below, both go
  through the logout. It returns to `/`, where a boot with no hint opens the save
  in this browser, or `/new` if there is none (ADR 0025 §8).
- **Only a `401` from the API counts**, and only on a retry (*amended 2026-12-30:*
  or to any other call after the unclear answer, §7). It counts even if
  Kinde then refuses the token refresh that follows it. If Kinde refuses a token
  before the retry is sent, nothing is known about the delete, and the session
  has expired as usual. `session.fetch` throws the same error for both today, so
  the delete needs a way to tell them apart.
- **A `401` that means the delete landed isn't an expiry**, so *You've been signed
  out* doesn't open.

If files were exported, the screen lists their names and says any of them can
be imported to keep planning in this browser. **Continue without an account**
goes to local mode at `empty`.

*Amended 2026-12-21:* when there was a save only in this browser, the screen says
what became of it:

- **Kept:** "Your account and its data have been deleted. The save in this
  browser is still here." The button is **Back to your save**, not Continue
  without an account.
- **Deleted too:** "Your account, its data and the save in this browser have been
  deleted.", then Continue without an account.
- **Its delete failed:** "Your account and its data have been deleted. The save in
  this browser couldn't be deleted.", with **Try again** and **Back to your
  save**.

*Amended 2026-12-30 (sc-54), after deleting an account on staging:*

- **Kinde's logout works after its user is deleted.** The next sign-in asks for
  an email, and Kinde answers "No account found with this email" for the old one.
- **The old session ends at once.** Straight after the `204`, the API refused the
  access token with a `401`, and so did a second delete. Kinde refused the token
  refresh.
- **The logout returns to `/` only if Kinde allows the exact address.** At first it
  stopped at Kinde's own "Signed out" page. The app sends its origin, which has no
  trailing slash, so the allowed logout redirect URL must have none either:
  `https://staging.fmsquad.app`. With that set, Kinde came back to the planner.
  Production needs `https://fmsquad.app`.
- **The delete took 649 ms**, on a warm stack.
- **If the logout can't start, the user stays on this screen.** It says "Couldn't
  finish signing you out. Check your connection, then try again.", and the button
  works again. Going on to the planner would leave Kinde's session open unsaid.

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
  no cost. *Amended 2026-12-21:* the stop after the downloads (§7) adds a second
  click after all, for those who download, because this reasoning didn't weigh
  a blocked download.
- **Typing `delete-account` or `DELETE`.** A fixed word names the API, not the
  user's account. `DELETE` doesn't say what is being deleted.
- **A banner nudging signed-out local users to sign up.** "No planning feature
  is account-only" (ADR 0001) argues against nagging, and §2's button is
  enough.
- **A signed-out card on `/account`** (2026-12-21). The author chose going straight
  to sign-in.
- **Asking about the browser-only save on the final screen** (2026-12-21). The tab
  is easily closed before answering, and the save would miss the downloads.
- **Exporting the open save from memory when its edits can't be sent**
  (2026-12-21). It is a second export path, and the delete needs the server
  anyway.

## Consequences

- **ADR 0025 §2** is amended, as §9 records. The "needs no other session state"
  line in ADR 0025's consequences no longer holds: the screen needs `email`.
- **ADR 0009 §12** gains the account button beside the menu. The menu's
  contents are unchanged.
- **Browsers may ask to allow multiple downloads** on the second file, and a
  page can't detect a download the browser blocked. That is why §7 stops after
  the downloads (*amended 2026-12-21*). §8's screen lists the file names again,
  but by then the account is gone.
- **The design note** already reads true: Change password sits in the account
  settings, and deletion and export are as it states. It needs no amendment.
- The visual layout of the account button's panel and the dialog remains build
  work. §5 settles the screen's (*amended 2026-12-29*).
