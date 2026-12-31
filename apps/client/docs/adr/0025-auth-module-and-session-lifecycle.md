# ADR 0025 — The auth module and the session lifecycle

Status: Accepted
Date: 2026-11-14
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/39-kinde-sign-in-integration.md`
Related: ADR 0001 (mode follows the live save), ADR 0002 (the optimistic write
queue), ADR 0008 (the signed-in hint), ADR 0009 (shell states and boot),
ADR 0010 (the upload prompt and sign-out), ADR 0011 (the API origin from the
hostname), ADR 0020 (the token seam); server ADRs 0011 (cold starts and
`/v1/wake`), 0014 (Kinde), 0015 (the session model), 0023 (rate limiting)

## Context

Server ADR 0014 chose Kinde, with sign-in as a redirect to hosted pages and the
SPA using `@kinde-oss/kinde-auth-pkce-js`. Server ADR 0015 settled how the
session behaves: in prod the access token is held in memory with silent refresh
through Kinde's cookie, tokens refresh under 2 minutes, a `401` gets one refresh
and one retry before sign-out, and an unreachable auth host is not a sign-out.
What was left was the client's side: one module that owns the session, and how
the rest of the app reaches it without knowing Kinde is behind it.

Two conflicts surfaced while deciding it:

- Server ADR 0015 puts `is_dangerously_use_local_storage` in **build-time**
  config, and says a prod build must not be able to set it. Client ADR 0011 §5
  promotes **one build** from staging to prod, and that bundle carries no
  environment. Under ADR 0011 there is no separate prod build.
- ADR 0002 keeps the account-mode write queue **in memory**. ADR 0010 §6 offers
  "Sign in again" so the queue drains under a fresh session. But a Kinde sign-in
  is a full-page redirect, so as written that option loses the edits it is there
  to save.

## Decision

### 1. The hostname picks the Kinde config

The function that derives the API origin from the hostname (ADR 0011 §5) returns
the whole environment instead:
`{ apiOrigin, kinde: { domain, clientId, audience, useLocalStorage } }`, or
`null`, which means local-only.

- **The apex entry hard-codes `useLocalStorage: false`.** It is built from
  literals, so no input can change it, and a unit test pins it. "A prod build
  cannot set the flag" becomes "the prod hostname never sets it". The bytes
  tested on staging stay the bytes production serves.
- Staging's entry points at Kinde's development environment. It sets
  `useLocalStorage` only while that environment is served from `*.kinde.com`
  (the spike in server ADR 0014). **Resolved 2026-11-15:** Kinde's development
  environment has the custom domain `auth.staging.<domain>`, so staging's entry
  sets `useLocalStorage: false` too, and no hostname sets it today.
- `localhost` gets a staging-Kinde entry only behind `import.meta.env.DEV`, so a
  production build drops it. Any other host, including a preview's
  `workers.dev` URL, gets `null`.
- Shipping staging's client id inside the prod bundle is harmless, because PKCE
  client ids are public.

### 2. `src/lib/auth/`: a private token source, a public `session`

> **Amended by ADR 0026 (2026-11-14):** `signed-in` carries `{ userId, email }`,
> with `email` from the ID token, for the delete dialog's typed confirmation.

**Inside: a `TokenSource` with two adapters.**

- `kinde.ts` wraps `createKindeClient`. `seam.ts` is ADR 0020's test-issuer
  token.
- ADR 0020's build-time constant picks between them, so a deployed bundle only
  ever contains the Kinde adapter. Nothing outside `auth/` imports either one.
- *Amended 2026-12-21 (client ticket 30):* the Kinde adapter uses the SDK for the
  redirect, the code exchange and the logout, but **sends the refresh itself**:
  one `POST /oauth2/token` with `credentials: "include"`, under a Web Lock
  shared by every tab. SDK 4.5.3 reports a refused refresh and an unreachable
  host alike, and its boot check looks for the httpOnly cookie in
  `document.cookie`, so on a custom domain it restores nothing. The SDK's own
  timers and tab sync are stopped, because two refreshers would replay a rotated
  token. On localhost the SDK still refreshes once as it loads, from a refresh
  token it keeps in `localStorage`.
- *Amended 2026-12-21:* a refresh that answers with another user's `sub` ends the
  session but keeps the hint, which is now the other user's. Tabs share the
  cookie, so another tab may have changed the account.
- *Amended 2026-12-22:* a tab whose hint is removed by another tab treats it as
  expiry (§7), so signing out in one tab signs out all of them.
- *Amended 2026-12-21:* a refused refresh is any `400` or `401` from the token
  endpoint, not only `invalid_grant`. Kinde answers a missing cookie with
  `invalid_request`.
- The interface is `restore()`, `token({ force })`,
  `redirectToSignIn(appState)`, `redirectToSignUp(appState)` and
  `redirectToSignOut()`.
- *Amended 2026-12-30 (sc-54):* `redirectToSignIn` also takes `{ prompt: 'login' }`,
  for a changed password (ADR 0026 §6).

**Outside: one `session` export.**

- `session.status` is a `$state` with four values:
  - `unavailable`: this host has no API.
  - `restoring`: the boot refresh hasn't settled yet.
  - `signed-out`
  - `signed-in`, carrying `{ userId }` (the token's `sub`).
- `session.signIn(returnTo)`, `session.signUp(returnTo)` and
  `session.signOut()`.
- *Amended 2026-12-30 (sc-54):* `session.signInForNewPassword(returnTo)` signs in
  again after Change password, and `session.passwordChanged` says when that sign-in
  completed. `session.forget()` ends a deleted account's session here, without
  leaving. `session.ongone` is set once a delete may have landed: the API's
  `401` then calls it, and isn't an expiry. `session.fetch` takes callbacks for when
  the request goes out and when its token is refused.
- `session.fetch(url, init)` is **the only way to make an authenticated API
  call**. It applies server ADR 0015's policy:
  - It attaches the bearer, and refreshes first if under 2 minutes remain.
  - On a `401` it forces one refresh and retries once.
  - A second `401`, or an `invalid_grant`, is **expiry** (§7).
  - An unreachable auth host throws `unreachable` and leaves the status as it
    was.

The remote `SaveStore` never sees a token. It calls `session.fetch` and maps a
thrown `unauthenticated` to its own error kind (ADR 0010).
`/v1/wake` uses plain `fetch`, on purpose.

### 3. The redirect round-trip

- **`redirect_uri` is `${origin}/auth/callback`**, a public route registered
  in Kinde for the apex, staging and `localhost:5173`. Previews have no auth,
  so they never get one.
- *Amended 2026-12-21 (client ticket 30):* the route shows "Signing you in…", and
  the page itself calls `goto` once `session` has finished the sign-in, so
  `auth/` never navigates inside the app.
- The route renders only the shell's skeleton. The SDK does the code exchange
  while `createKindeClient` runs. Then `on_redirect_callback` calls
  `goto(returnTo, { replaceState: true })`, which drops `code` from history.
- If the exchange fails (the user cancelled, an `invalid_grant`, or a `state`
  mismatch), the route goes to `returnTo` signed out, with a toast saying
  "Sign-in didn't complete." *Amended 2026-12-21 (ADR 0026 §1):* if `returnTo` is
  an account route, it goes to `/` with the same toast, because an account
  route opened signed out redirects to sign-in and would loop.
- **Only `app_state: { returnTo }` survives the trip.** `returnTo` must be a
  same-origin path, and is checked on the way back. Everything else that matters
  is already durable: a local save in IndexedDB, and `pending-upload` and
  `pending-writes` (§4) in `meta`. ADR 0006's kept create-form draft is
  in-memory and is lost. That is accepted, because sign-in is never reached from
  mid-form.
  *Amended 2026-12-29 (sc-54):* a password change also leaves a one-time marker
  in `sessionStorage`, so `/account` can say "Password changed." (ADR 0026 §6).
  - It is set just before the redirect that Change password starts.
  - The callback removes it, whether or not the sign-in completed. Any other
    sign-in or sign-up removes it as it starts, so a change abandoned at Kinde
    can't be announced later.
  - It isn't a cookie, because `sessionStorage` stays in the one tab and is never
    sent to a server.
- **"A session starts" (ADR 0010) is a state, not an event.** It is any change
  of `session.status` into `signed-in` from any other value, and that includes
  the post-paint restore at boot. The upload module watches the status in an
  `$effect` and applies its own guards. `auth/` never imports it. The upload
  module never asks how the session began, and stored declines keep a boot
  restore from nagging.

### 4. `pending-writes`: the queue survives a redirect

> **Amended 2026-12-27, planning sc-53:** `pending-writes` is a list, and each
> expiry adds its own stash. One entry would let a second tab's expiry, or
> another user's, overwrite a stash that hadn't been replayed.
>
> - **A stash also holds:**
>   - the save's name, for the messages below;
>   - the batches waiting behind `in_flight`, such as an Advance Season or its
>     undo, unchanged and in order;
>   - the version of each row that `queued` changes. Without it, a replayed edit
>     would take the version of the freshly loaded row, and overwrite newer work
>     from another device without a conflict.
> - **Which save opens.** A local save still opens first (ADR 0031 §1), and the
>   stash waits. Once its user is signed in, a notice says "Your unsent changes
>   to “Road to Europe” are kept. They'll be saved when you next open it." With
>   no local save, the newest stash belonging to the signed-in user names the
>   save to open, ahead of the account's active one (ADR 0009 §8).
> - **Replay runs when the stash's save opens**, oldest stash first. Stashes for
>   other saves wait until those are opened. Within a stash the order is the
>   queue's own: `in_flight`, the waiting batches, then `queued`.
> - **A queued edit is sent with its stashed version**, unless an earlier batch
>   in the replay changed the same row. Then it takes the version that batch
>   returned, or the user's own edit would look like a conflict.
> - **Only one tab replays a stash.** Two tabs signing back in could otherwise
>   both send it.
> - **A conflict drops everything still waiting in the queue**, as it does for
>   any other edit, not only the row that clashed. This is accepted for v1. The
>   notice says that changes, in the plural, weren't saved.
> - **If the save was deleted elsewhere**, the stash is discarded, boot's usual
>   rule picks the save to open, and a notice says "“Road to Europe” was deleted
>   on another device, so your unsent changes couldn't be saved." This needs the
>   account's list of saves to have loaded without that save. If the list can't
>   be loaded, the stash stays.
>
> **Amended 2026-12-29, planning sc-206:**
>
> - **The save a stash opens becomes the active one.** It is marked once it has
>   loaded, as a switch does (ADR 0031 §5), and a failure to mark it is ignored.
>   Otherwise the next boot would open a different save with no explanation.
> - **The "are kept" notice shows for any stash that is waiting**, not only
>   behind a local save: whenever the signed-in user has a stash for a save that
>   isn't open. Each such save gets its own notice. It can be dismissed, and
>   returns on the next page load while the stash still waits.
> - **Stashes are replayed one at a time.** A stash enters the queue only when its
>   turn comes, so a conflict drops the rest of that stash and no other. After the
>   reload the next one is replayed, and its row versions keep that safe. The
>   notice shows once, even if more than one stash conflicts.
> - **`invalid` and `full` are treated as a conflict is**, and the notice is
>   plural for all three. A temporary failure, such as `unavailable`, drops
>   nothing: the stash stays until it can be sent.
> - **Known limit: a return after 24 hours can look like a conflict.** The server
>   forgets batch keys by then (server ADR 0006). If `in_flight` had landed but its
>   reply was lost, resending it conflicts, and the notice says changes weren't
>   saved when some were. No newer work is overwritten. This is accepted for v1.
> - **Signing out keeps the stashes that are waiting** (§8). Deleting the account
>   removes that user's stashes, because nothing could replay them.
>
> **Amended 2026-12-30, building sc-206:**
>
> - **`queued` is a list of batches**, not of `Edit`s. Each row in one carries its
>   version, and each batch keeps one `batch_id`, so a replay cut short after a
>   batch landed can go again without applying it twice.
> - **A session that ends during a replay updates that stash in its place**, with
>   what is still unsent. A second one would hold the same changes twice.
> - **Deleting a save here drops its stashes**, with no notice.
> - **Discarding unsent changes drops the stash being replayed.** When a replay
>   is held, its changes are among those the user agrees to lose, whether they
>   open another save (ADR 0031 §5) or sign out anyway (§8). Stashes whose turn
>   hasn't come stay.
>
> The text below is the original. It still holds where this doesn't change it.

Whenever the queue can't drain under the current session, it is stashed in
`meta` under the key `pending-writes`:
`{ user_id, save_id, in_flight: Batch | null, queued: Edit[] }`.
Both parts are JSON-plain already (ADR 0002 §7).

- **Written** at expiry (§7), as soon as the queue isn't empty. It doesn't wait
  for the user to click anything, so a tab closed on the expiry modal still
  keeps the edits.
- **Replayed** once a session belongs to the same `user_id`:
  - Load the save.
  - Resend `in_flight` unchanged. It is the same `Batch` with the same
    idempotency key, so a batch that had in fact landed replays its result
    rather than applying twice.
  - Re-apply `queued` optimistically on top, and dispatch it as usual.
  - A `conflict` takes the normal path (reload, then "your change was not
    saved"), so the version checks keep a late replay safe without any extra
    rule.
- **Cleared** once the replay is applied, or when the user confirms losing the
  edits (§7).
- **A different user signing in** leaves the record alone, as with
  `pending-upload`.
- When the queue is empty, nothing is written. A plain sign-in from local mode
  never writes one.

### 5. Boot and the signed-in hint

- **The hint is `localStorage` key `fmsp.signed-in` with the value `"1"`.** It
  holds no `sub`. The guards in `pending-upload` and `pending-writes` compare
  against the *restored* session, never against the hint.
  - It is set when the status becomes `signed-in`.
  - It is cleared on sign-out, on a restore that returns `invalid_grant`, and
    on expiry.
- **A live local save while the status is `restoring`:** the save renders at
  once (ADR 0009). The menu's account section shows a neutral placeholder, so
  it never shows "Sign in" and then flips. ADR 0010's "only in this browser"
  warning waits for `signed-in`. After that, ADR 0010's two-mode menu applies,
  and mode still follows the save (ADR 0001).
- **The auth host is unreachable at boot**, which is not a sign-out (server
  ADR 0015):
  - **With a local save:** nothing visible changes. The account section reads
    "Can't reach your account right now", the hint stays, and the restore
    retries on the next interaction with the menu, or on `online`.
  - **With no local save** (the shell is `checking`): a full page reading
    "Can't reach your account", with **Retry** and a secondary **Continue
    without an account**. The secondary action goes to local mode and `empty`
    and keeps the hint. It is never a silent `empty`, because that would look
    exactly like a lost account.
- **When the status is `unavailable`**, account routes and the menu say
  "Accounts aren't available on this site" (ADR 0011).

### 6. Waking the API

- **The wake fires twice, both times from `auth/`.**
  - When the user clicks Sign in or Sign up, just before the redirect. It uses
    `fetch(..., { keepalive: true })` so it survives the unload, and the stack
    boots while the user types on Kinde's page.
  - In parallel with the boot restore when the hint is set. It carries no
    token (server ADR 0015).

  `/auth/callback` doesn't fire one.
- **"Waking up" shows only while the user is waiting on a read.** That is
  `checking`'s `listSaves` and the first `loadSave`, including the one after the
  callback. Writes are optimistic, so they never show it.
  - **After 1.5 s** with no answer, the skeleton gains one line: "Waking up the
    server — this can take a few seconds."
  - **At 20 s for one attempt**, it is ADR 0009's transient case: one automatic
    retry, then §5's "Can't reach your account" page.
- **Timeouts** are 20 s per attempt for the first API call of a page load, and
  10 s for every call after it. These are the remote store's internal retries
  under ADR 0002.
- **All three figures are estimates, not measurements.** They are tunable, and
  are checked on the staging smoke (ADR 0020). *Amended 2026-12-30, planning
  sc-55:* they are measured once by hand instead, after staging has been idle,
  and the results are recorded here. A smoke usually meets a server that a deploy
  has just woken, and one slow start shouldn't block a release.
  *Measured 2026-12-31 on staging (sc-55):* with the container and the database
  both asleep, `/v1/wake` answered in 3.6 s, and in under 0.3 s once awake. Over
  the 26 hours before, the first request after an idle spell of 20 minutes or
  more took 2.5 to 3.9 s. All three figures stay as they are. A signed-in page
  load from idle wasn't timed.

### 7. Expiry: one modal, no loop

> **Amended 2026-12-27, planning sc-53:**
>
> - **The modal is only for an open account save.** If the session ends over a
>   local save, nothing is at risk and planning carries on, so there is no modal
>   and no toast. The menu goes back to **Sign in / sign up**, and account pages
>   say "Your session has ended".
> - **An import under review is lost** in the sign-in redirect, because the
>   review is never stored (ADR 0014 §2). While one is open, the modal adds "The
>   import you were reviewing won't be kept. You'll need to add it again."
> - **Continue without an account** counts its N changes as ADR 0010 §6 does. It
>   clears only the stash this expiry added, because N counts no others.

At a second `401` or an `invalid_grant`:

1. `session.fetch` stops calling the API. Every later call throws
   `unauthenticated` at once, with no refresh and no retry. This is server
   ADR 0015's "no loop", enforced at the choke point.
2. `pending-writes` is written if the queue isn't empty (§4). The hint is
   cleared.
3. The account save stays on screen, read-only, behind one blocking modal,
   shown once per expiry:

   > **You've been signed out**
   > Sign in again to carry on with *Save name*. *(When edits are stashed:)*
   > Your last few changes are kept and will be saved when you're back.
   > **Sign in again** · Continue without an account

   - **Sign in again** redirects with `returnTo` set to the current path, and
     §4's replay follows.
   - **Continue without an account** asks a second time when edits are
     stashed, with ADR 0010's wording: "N changes haven't reached your account
     and will be lost. Continue anyway / Sign in again". It then clears the
     stash and everything that came from the account. It lands on the live
     local save, or on `empty` → `/new`.

**A voluntary sign-out that hits `unauthenticated` while draining** (ADR 0010
§6) opens this same modal. That replaces ADR 0010's separate expired variant
of the dialog.

A `rate_limited` refusal with `new_account` (server ADR 0023) is not expiry.
The user stays in local mode with that kind's own message.

### 8. Voluntary sign-out

> **Amended 2026-12-29, planning sc-206:** step 2 leaves `pending-writes` alone.
> A waiting stash belongs to a save that isn't open, so the drain can't send it.
> It is replayed when the same user is back (§4).
>
> **Amended 2026-12-30, building sc-206:** a stash can also belong to the open
> save, when its replay is held. The dialog counts its changes among those that
> will be lost, so *Sign out anyway* drops that stash. The others stay.

1. Drain, as ADR 0010 §6.
2. Clear the hint and everything that came from the account.
3. Call Kinde's logout redirect, with `logout_redirect_uri` set to the origin
   `/`.

The return trip is a boot with no hint, which lands on the live local save or on
`/new`. Because the hint is cleared **before** the redirect, a logout that never
comes back can't leave a stale hint behind.

*Amended 2026-12-29 (sc-54):* deleting the account uses steps 2 and 3 with the
final screen between them, and skips the drain (ADR 0026 §8).

## Rejected

- **Two builds, one per environment.** This keeps server ADR 0015's
  build-time wording, but breaks ADR 0011's rule that the bytes tested on
  staging are the bytes production serves.
- **The 401 retry policy in the remote `SaveStore`.** The rules belong to the
  session, not to saves. A single choke point also means no future caller can
  skip them.
- **A "session started" event from `auth/`.** The status already says it, and
  an event would couple `auth/` to the upload module's timing.
- **Admitting the loss on "Sign in again."** Without the stash, the option
  would be "Sign out anyway" plus a redirect, and ADR 0010's option would be
  pointless.
- **Writing the stash only on clicking Sign in again.** A tab closed on the
  modal would lose the edits.
- **Putting the `sub` in the hint.** No guard needs it before the restore, and a
  bare flag holds nothing worth reading.
- **Falling to `empty` silently when the auth host is unreachable.** It looks
  exactly like a lost account.

## Consequences

- **Server ADR 0015's "gated at build time"** now reads, for this client,
  "gated by hostname". The guarantee is the same: prod never sets the flag.
  A note goes on the server's session-model ticket. The server repo's ADR file
  isn't edited from here.
- **ADR 0002:** the queue is still in memory, but a queue that can't drain is
  stashed as `pending-writes`.
- **ADR 0009:** boot gains the unreachable-auth branches and the `restoring`
  placeholder. *Amended 2026-12-27, planning sc-53:* a stash can also name the
  account save that boot opens (§4).
- **ADR 0010 §6:** the expired variant of the sign-out dialog becomes §7's
  modal.
- **ADR 0011 §5:** the hostname now carries the Kinde config as well as the
  API origin.
- **Kinde configuration (build work):** callback URLs and logout redirect URLs
  for the apex, staging and `localhost:5173`, in the matching Kinde
  environment.
- **The account screen** (ticket 40) renders `session.status` and reuses §7's
  modal, and needs no other session state.
- **The staging smoke** (ADR 0020) gains a check of the §6 timings on a cold
  stack. *Amended 2026-12-30, planning sc-55:* it doesn't. See §6.
