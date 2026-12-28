# ADR 0010 — The local-save upload prompt, and sign-out

Status: Accepted
Date: 2026-11-10
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/12-local-save-upload-on-signin.md`
Builds on: ADR 0001 (shared seam), ADR 0002 (storage interface contract),
ADR 0003 (local storage mechanism), ADR 0004 (snapshots and undo), ADR 0009
(routing, the app shell and the active save); server ADR 0006 (batch
idempotency) and ADR 0009 (API endpoint surface)
Amends: ADR 0003 section 1 and section 9 (two new `meta` entries, cleared by
`deleteSave`); ADR 0009 section 8 (resuming an interrupted upload at boot) and
section 12 (the menu of a signed-in user whose save is local); ADR 0001's
storage-cap constraint (narrowed, see section 1)

## Context

Upload is the only transition between the two modes (ADR 0001). ADR 0002 fixed
its order: `remote.checkCapacity(doc)`, then `remote.createSave(doc, batchId)`,
then, only after `applied`, `local.deleteSave(id)` and a re-run of the selector.
A refused or failed upload leaves the local save live. ADR 0003 made sign-out
touch no IndexedDB. ADR 0004 added one line to the prompt when the local save
has a snapshot. ADR 0009 made a local save win at boot with no network call,
even when the signed-in hint is set, and left a local save beside the hint to
this decision.

What remained: when the prompt appears and what re-triggers it; what the app
does while the upload is in flight; retry; how an interrupted upload is told
apart from one that never landed; what sign-out does to unsent edits; and
whether a barely-touched local save is offered at all.

The anti-goal governs every answer: *a local-only user losing their saves when
they create an account.*

## Decision

### 1. The prompt appears once a working session exists

The prompt is shown after the account exists and holds a valid session — in
practice, after email verification, whichever identity provider runs it. The
capacity preflight (`POST /v1/capacity-check`) runs as the prompt opens. Over
the cap, the prompt explains and offers only **Keep it in this browser**.
*Amended 2026-12-27, building sc-52:* only `full` takes
Upload away. If the check fails in any other way, Upload stays, and the upload
itself reports what is wrong.

**ADR 0001's constraint is narrowed** from "checked before the account is
created or the local save is moved" to **"checked before the local save is
moved"**. The first half guarded the automatic upload, where a refusal after
sign-up stranded the save. Under a prompt, declining or being refused leaves the
save live, so nothing is lost; and the cap is per user, so there is no one to
check against before the account exists.

Rejected: a public endpoint exposing the cap so the sign-up form can warn. It
costs an endpoint to warn about something that can no longer hurt the user.

### 2. The trigger is a state, and a "no" sticks per user

The prompt appears **whenever a session starts while a local save is live** —
sign-up and sign-in alike. An existing account gains the upload as simply
another save; nothing merges.

- **Declining is remembered per user**, as a `meta` entry keyed
  `upload-declined:<user_id>`. The prompt does not return on later boots for
  that user; a different account signing in on this browser is still asked.
- **After a decline, the account-mode warning is the only way back**: "This
  save exists only in this browser…", always visible while the save is local,
  not dismissible, with an **Upload** action.
- **"Not now" and "no" are one answer.** A snooze would be a second state and a
  timer for an offer the warning already makes permanent.
- A signed-in user whose live save is local has the menu of both modes where
  they meet: **sign-out**, and **Upload** in place of sign up / sign in. This
  amends ADR 0009 section 12 item 4, which assumed the menu followed the mode.

### 3. The upload is a short blocking step

- **Upload** turns the prompt into a progress state, "Uploading *Save name*…",
  modal over the app.
- **Writes are refused while it runs**, enforced in `storage/upload.ts`, not
  only by the modal covering the screen. *Amended 2026-12-27, building
  sc-52:* the module is `storage/upload.svelte.ts`, because it holds runes.
  It borrows the save through `activeSave.lend`, which drains the queue and refuses edits.
  If the queue can't drain, nothing is sent and the modal says so.
- **The document is captured after the queue drains**, so what is sent is
  exactly what IndexedDB holds. *Amended by ADR 0031 (2026-12-21):* except the
  save's name, which takes a number when the account already has one like it.
- **On `applied`**: `local.deleteSave(id)`, reassign `activeSave.current` to the
  remote save, close the modal, toast "*Save name* is now on your account".
- **On any other outcome**: unfreeze; the modal says what happened and every
  message ends **"Your save is still in this browser."** `invalid` lists the
  per-row rejections in the shared package's shape; `full` explains the cap;
  `outdated` is ADR 0003's overlay.
- *Amended 2026-12-27, building sc-52:* **the local delete names
  the revision that was sent.** If another tab changed the save meanwhile, it isn't deleted.
  The modal says so, and Try again opens the prompt again,
  since the change may have left an undo, then uploads the latest version beside the first.
  A tab still open on a local save that another tab has uploaded reopens
  from the account at its next write or check, instead of going to `/new`.
- **No cancel.** A cancel cannot recall a `createSave` already in flight, so it
  would promise something false. Closing the tab is the real cancel, and
  section 5 covers it.

### 4. Retry

- **Only `unavailable` retries automatically**: network failure, 5xx, timeout,
  a cold start that fails. **Three further attempts at about 1, 3 and 9
  seconds**, all under the same `batch_id`, with the progress line changing to
  "Still trying…".
- **Definite answers are never retried**: `full`, `invalid`, `outdated`.
  `unauthenticated` shows "Sign in again to upload", and the save stays live.
- **When retries run out**: "Couldn't reach the server. Your save is still in
  this browser", with **Try again** and **Close**. **Try again reuses the
  `batch_id`**, because a lost `201` may mean the upload landed.
- *Amended 2026-12-27, building sc-52:* **`rate_limited` isn't
  retried automatically either.** It keeps the record and offers Try again.

### 5. An interrupted upload: the `pending_upload` record

> **Amended 2026-12-27, building sc-52:** every new upload mints
> fresh ids and a new `batch_id`, not only one whose local revision changed.
>
> - **Why:** those ids are only ever sent with one document. "Already exists"
>   then proves that document landed, and never an older version of the save, so
>   later edits can't be deleted by mistake.
> - **The save's id changes when it moves to the account**, and so does every
>   entity's.
> - **A record is reused only when its user, save and revision all match.** Then
>   the retry sends the same document under the same `batch_id`. Any other
>   upload replaces the record.
> - **The record also holds `fresh_ids`**, in the order they were minted. It
>   keeps the ids and not the document, so a browser that is nearly out of
>   storage can still upload.
> - **The account's saves list must show the save before the local copy is
>   deleted**, after `applied` as well as "already exists". A replayed `applied`
>   can describe a save since deleted on another device. If it isn't listed, the
>   record is cleared, the local save stays, and Try again uploads it under new
>   ids.
>
> - **An upload resumes by itself only while its record still matches.** If the
>   save has changed since, the prompt opens again, even from the bar or the menu:
>   an Advance Season in between leaves an undo that only the prompt mentions
>   (ADR 0004 §7). A user who has declined is not asked at boot.
> - **Two tabs send one upload.** Keeping the record returns the one already
>   there when it matches, so both send the same ids and `batch_id`.
>
> The text below is the original.

A local save beside a set signed-in hint may be an upload whose tab closed
**after** the server stored it (the `201` was lost) or **before** the request
landed. The client cannot tell which without asking, and the wrong guess either
duplicates the save or deletes the only copy.

- **Written** to `meta` under the key `pending-upload`, just before `createSave`
  is sent: `{user_id, save_id, batch_id, revision}`, where `revision` is the
  local revision of the captured document. *Amended by ADR 0031 (2026-12-21):* it
  also holds the name being sent, so that a replay sends the same document.
- **Cleared** in the same transaction as `local.deleteSave(id)` after
  `applied`, and on a definite refusal (`full`, `invalid`, `outdated`). It
  **stays** whenever the outcome is unknown: `unavailable` after retries, or a
  closed tab.
- **At boot**, the shell still renders the local save at once with no network
  call (ADR 0009). Afterwards, if a `pending-upload` exists **and its `user_id`
  matches a valid session**, the upload module reopens section 3's modal as
  "Finishing your upload…":
  - **Local `revision` unchanged**: replay `createSave` with the stored
    `batch_id` and the same document. Within the server's 24-hour
    `applied_batches` window the original `201` is replayed; either way the
    client deletes the local copy after `applied`.
  - **Past 24 hours**, the batch record is pruned and the server sees a create
    for a save id this user already owns. **The client treats a distinct
    "already exists" answer as landed** and deletes the local copy — safe,
    because the local copy is unchanged since it was sent. *Provisional on
    server ticket 13, which owns that response.*
  - **No session, or a session for another user**: leave the record, keep the
    local save live; it resumes when that user next signs in.
- **Local `revision` changed** — the resume failed offline, the user closed the
  modal and kept editing — so the stored key describes an older document. **The
  next upload mints fresh ids** for the save and every entity, as import does
  above the interface, under a new `batch_id`. The worst case is an older copy
  beside the new one on the account, which the user can delete: never a loss,
  never a collision.

### 6. Sign-out drains first

> **Amended by ADR 0025 (2026-11-14):** the expired variant below ("Sign in
> again" in place of Stay) is replaced by ADR 0025 §7's single "You've been
> signed out" modal. Unsent edits are stashed as `pending-writes` rather than
> lost across the sign-in redirect. Draining and the other dialog are
> unchanged.

> **Amended 2026-12-27, planning sc-53:**
>
> - **Sign-out uses the drain as it is**, with no retries of its own. Section 4's
>   1, 3 and 9 seconds would stack on the ones the remote store and the drain
>   already make. If it fails, nothing is lost yet, and **Stay signed in** lets
>   the user try again. Section 4 still governs the upload.
> - **N counts distinct changed rows**, and an Advance Season or its undo counts
>   as one. The queue merges repeated edits to a row, so it can't count what the
>   user did.

- **Sign-out drains the queue** with "Saving your changes…", under section 4's
  retry policy.
- **If it can't drain** (`unavailable` after retries): "**N changes haven't
  reached your account and will be lost.** Sign out anyway / Stay signed in",
  focus on Stay. Unsent edits are not kept locally: that would turn account
  data into a local save, against "sign-out clears only what came from the
  account".
- **If the session has expired** (`unauthenticated`), the same dialog offers
  **Sign in again** in place of Stay, so the queue drains under a fresh
  session.
- **Where it lands**: the selector re-runs. Usually that is `empty` → `/new`
  (ADR 0009). **A user who declined the upload keeps their live local save** —
  sign-out never touches it, and they stay on it.

This is the same drain ADR 0009 section 9 uses for a save switch; no new
machinery.

### 7. Every local save is offered, and none is discarded

- **The prompt appears whenever a local save exists**, however small. The
  common returning user has none and never reaches it; the selector's existing
  check is the whole cost, and no migration runs (ADR 0003).
- **The prompt shows enough to judge**: the save's name, club, active season
  and player count — and ADR 0004's undo line when a snapshot exists.
- **Two buttons: Upload, and Keep in this browser.** No discard. Deleting a
  save belongs in the saves list behind its own confirm; beside Upload it
  invites the loss the anti-goal names. *ADR 0031 (2026-12-21) gives the browser
  save that Delete… on `/saves`; the prompt still has two buttons.*

Rejected: an "untouched" test (no players, no edits since `/new`). Any such
test eventually misjudges a real save, and a wrong discard cannot be undone,
whereas declining costs one click.

## Consequences

- `storage/upload.svelte.ts` owns the prompt's state machine, the write
  freeze, the retry policy, the `pending-upload` record and the boot resume. It remains the
  only module that moves a save between the two implementations. *Amended by ADR
  0031 (2026-12-26, building client ticket 32):* the active save opens both as
  well, to list a browser save beside the account's.
- **ADR 0003 is amended**: `meta` gains `upload-declined:<user_id>` and
  `pending-upload`, and `deleteSave`'s single transaction also clears
  `pending-upload` when it names that save.
- **ADR 0009 is amended**: step 2 of the boot order is followed, after first
  paint, by section 5's resume; sign-out lands on a declined user's local save
  rather than `empty`; and the menu of a signed-in user with a local save holds
  sign-out and Upload.
- **Server ticket 13** owes a distinct "already exists" `conflict` for a
  `createSave` whose save id the user already owns, and inherits the narrowed
  storage-cap constraint.
- Minting ids for an upload reuses import's id-minting, so that code
  must be callable on a whole `LoadedSave`, not only on import rows.
