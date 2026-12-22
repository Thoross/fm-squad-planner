# ADR 0031 — The saves page: named saves, any save can be deleted, and a browser save has a way out

Status: Accepted
Date: 2026-12-21
Deciders: author + Claude Code session (grilling on the Saves frames in Figma)
Source: Figma, FM Squad Planner, Screens › Saves
Amends: ADR 0009 §7 (setup asks for a save name), §9 (the switch order) and §10
(what the replace confirm says after an export); ADR 0010 §§3, 5 (an upload's
numbered name) and §7 (where a browser save is deleted); ADR 0017 §4 (an
import's numbered name) and §5 (the file name); server ADR 0001 (two columns)
and server ADR 0009 §4 (`SaveSummary`)
Related: ADR 0002 §9 (the selector), ADR 0026 (the account screen), server ADR
0022 (three saves, 10 MiB)

## Context

ADR 0009 put the list of saves at `/saves` and fixed the order of a switch. The
Figma frames then drew the page, and drawing it exposed what was undecided:

- **A dead end.** A browser save always loads first (ADR 0002 §9). A signed-in
  user who chose *Keep in this browser* could open an account save only by
  uploading the browser save. With three saves already in the account, they had
  to delete one of those first.
- **No delete for the open save.** Someone with one save had to start a
  throwaway save to delete it, and then couldn't delete the throwaway. The
  server never required this: deleting the active save clears the pointer
  (server ADR 0009 §4).
- **Nothing to call a save.** Rows used the club, dialogs and files used the
  manager. A journeyman's club changes, and one manager name can cover several
  careers.
- **No edit time.** ADR 0009 §8 opens the save "updated most recently", but
  nothing records that for a save as a whole.

## Decision

### 1. A browser save still loads first, and can now be deleted

The selector is unchanged: while a browser save exists, account saves can't be
opened, and **New save** and **Import save…** on `/saves` stay disabled. The
browser save's row has **Upload** and **Delete…**, so there is always a way
through that doesn't cost an account save. The page's copy names both.

### 2. Any save can be deleted, the open one included

Each row has at most two actions:

| Row | Actions |
|---|---|
| Browser save (always the open one) | Upload, Delete… |
| Open account save | Delete… |
| Any other account save | Open, Delete… |

There is no Export on a row. The save menu exports the open save, and the delete
dialog offers **Export it first**.

Deleting the open save:

- The dialog says **"This is the save you have open."** and names what comes
  next: "“Road to Europe” will open next." or "You'll go to setup next."
- **Its queue is stopped, not drained**, because the edits are going with it. A
  batch already in flight is waited for, so the delete carries the current
  `revision`.
- Afterwards the selector re-runs, and boot's rule picks the next save (ADR
  0009 §8): the active one, or else the one edited most recently. Deleting the
  open account save clears the active pointer, so that case is always the most
  recently edited. The user stays on `/saves`. With no saves left, they go to
  `/new`.
- A failed or unconfirmed delete changes nothing, and the queue resumes.

### 3. A save has a name

- `saves` gains **`name`**: required, never blank, in both modes and in the
  export file.
- **Setup prefills it from the manager name** and follows that field until the
  user edits the name, as *Took charge* follows *Starts*. After that the two are
  separate. It is changed in save settings. While it still follows a blank manager
  name, only the manager name's error shows.
- **Existing saves and older files take their manager name.** Locally and on
  import this is one step in ADR 0003's migration chain, and on the server a
  backfill.
- **Names needn't be unique.** An **import into the account, or an upload**,
  whose name is already in use takes the next free number, "Sam Okafor (2)". A
  name that already ends in a number is counted on, not nested: "(3)", never
  "(2) (2)". Names are compared trimmed and in any case. A name the user types is
  never changed or refused.
- **An upload's number is fixed before the first send** and stored in
  `pending-upload`. A retry must send the same document under the same
  `batch_id`, or the server answers `key_reused` (server ADR 0010 §1). The local
  copy is not renamed.

**The name is what identifies a save**, in rows, dialogs, messages and file
names. The header doesn't show it: it says which club and season is being edited
(ADR 0009 §12).

- In a sentence the name is quoted. A dialog naming what will be lost reads
  “Road to Europe”, Sam Okafor's save at Norwich and Crewe, with 64 players and 3
  formations. When the name is the manager's, it is not said twice: "Sam Okafor's
  save at Norwich and Crewe, …".
- A file is `<save name> — <game_label> — <YYYY-MM-DD>.fmsp.json`.

### 4. A save records when it was last edited

- Every applied batch sets the save's **edit time**, beside its `revision`. A
  row's own `updated_at` can't stand in for it, because deleting a row leaves no
  time behind. The server's clock sets it in account mode, the browser's in
  local mode.
- `SaveSummary` gains `name`, `edited_at`, and the active club's name and active
  season's label (the season is null when the club has none).
- The row shows it: "Edited 3 days ago".
- **The list keeps its order, oldest save first**, so rows don't move as saves
  are edited.

### 5. Open loads first, then marks active

The switch becomes: drain, **`loadSave(id)`, reassign `current`, then
`setActiveSave(id)`**, and go to `/`.

- **If the load fails**, nothing has changed: "Couldn't open “Road to Europe”.
  “First career” is still open. Check your connection and try again.", with **Retry**.
- **If the save was deleted on another device**, the message is "“Road to Europe”
  was deleted on another device." There is no Retry, and its row goes.
- **If only `setActiveSave` fails**, the save opens anyway and nothing is said.
  The pointer decides only which save the next visit starts in.

The refusal when the old save can't drain is unchanged.

### 6. After an export, the dialog names the file

In the delete dialog and in local mode's replace confirm, **Export it first**
adds: "Sent *<file name>* to your browser. Check it's in your downloads before
you delete." (or "…before you go on."), and the button becomes **Export again**.
The confirm button stays enabled.

A page can't tell whether the browser saved a download or blocked it, so the
copy claims only that the file was sent. ADR 0026's stop after the downloads
isn't needed here: these dialogs already wait for a second click.

## Rejected

- **Opening account saves beside a browser save.** It needs a per-browser
  "last opened" pointer and changes the boot order, the selector, sign-out and
  the "only in this browser" bar, for a case Delete… already resolves.
- **An optional name with a fallback.** Every place that names a save would
  handle the blank, and renaming the manager would silently rename the save.
- **Unique names.** Import and upload would need an error for a clash, at the
  moments that must never lose a save.
- **Export on every row.** Three buttons on a phone row, for something the menu
  and the dialog already offer.
- **A checkbox confirming the file arrived.** It blocks people who can see the
  file and proves nothing about those who can't.
- **`setActiveSave` first, undone if the load fails.** The undo can fail for the
  same reason the load did.

## Consequences

- **The wire moves**, with the API first and its minimum raised to match: a
  client without `name` would strip it, and its `createSave` would be refused.
- The local `schema_version` moves, so a file exported after this change is
  refused by an older client as made by a newer version (ADR 0017 §1).
- The stored edit time backfills from the newest `updated_at` among a save's
  rows.
- Files exported before this change import as before: the file name is never
  read.
- The glossary gains **Save name**.
