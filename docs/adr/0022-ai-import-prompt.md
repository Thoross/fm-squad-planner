# ADR 0022 — The AI import prompt: the format document embedded, copied from the import screen

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/21-the-ai-import-prompt.md`
Related: server ADR 0008 (the canonical import format; the prompt is the
client's), ADR 0009 (routes name screens), ADR 0014 (the import pipeline),
ADR 0016 (the import review screen), ADR 0020 (test strategy)

## Context

The design note's first-pass adapter is the author's path: FM screenshots →
AI → canonical file. "The repo ships a prompt the author can hand to an AI
alongside screenshots to produce a conforming file." Server ADR 0008 made that
prompt **the client's**, written against the shared package's generated format
document, and made conversion (display text → slot codes, plain numbers,
`YYYY-MM-DD`, vocabulary values) the prompt's job.

The format document is `renderFormatDocument()` in
`@thoross/fm-squad-planner-shared/import-format`, which the client pins
exactly. The same pin supplies the decoder and Group A that check the file the
prompt produces. The package is published `restricted`, so an AI cannot fetch
the document from a link. The document is about 450 lines, most of it the
nation table.

ADR 0014 §1 takes a `File` and picks the adapter by extension. An AI's answer
arrives as text in a chat.

## Decision

### 1. The prompt embeds the format document, at build time

The prompt is two parts, joined at build time:

1. **A preamble the client writes** (§5), covering what only screenshots raise.
2. **`renderFormatDocument()`, verbatim**, from the pinned package.

It lives as one module under `src/lib/import/`, exporting the composed string.

- **A Vitest node test asserts the shipped prompt contains the current
  `renderFormatDocument()` output.** A package bump that changes the format
  cannot ship a stale prompt.
- Rejected: a hand-written summary of the format. It reads better and drifts
  on the first vocabulary change. Rejected: referencing the document by link.
  The package is restricted, so the AI could not read it.

### 2. One fixed prompt, copied from `/import`

- **A single Copy prompt button on `/import`**, beside the file picker. It
  writes the composed string to the clipboard. There is no download, no docs
  page and no route of its own (ADR 0009's routes name screens).
- **The prompt does not vary.** Not by game version, since the FM26/FM27 label
  is only a label and the format has no game field. Not by club or save. It is
  a static string in the bundle, so it works in local mode with no network
  call.
- **No roster is injected.** Listing the stored squad's names invites the AI to
  emit rows for players absent from the screenshots, or to "correct" a name it
  read into one it was given. That is the error review is worst at catching,
  because the row looks right. Spelling drift is already handled by
  `normaliseName`, the near-match hint (ADR 0014 §5) and review (ADR 0016).

### 3. The prompt asks for JSON

The preamble asks for **one JSON array in a single fenced block, with nothing
before or after it.** The embedded document still describes both forms.

- In CSV, one row with a wrong cell count or an unquoted comma is an
  `ImportFileError`, and the whole file fails. In JSON, a bad value stays a
  rejection on its own row, fixable on review. Keyed objects also spare the
  model from counting commas across 21 sparse columns.

### 4. Paste feeds the same pipeline (amends ADR 0014 §1)

`/import` gains a **Paste** text area beside the file picker.

- The text becomes `new File([text], 'pasted.json')` and goes through the JSON
  adapter. Nothing sniffs content, and there is still one pipeline.
- **One wrapping code fence is stripped first** (```` ```json … ``` ````), since
  selecting by hand in a chat often takes it. That is the only cleanup.
  Anything else wrong is the decoder's `ImportFileError`, reported as usual.
- **Paste is JSON only.** The prompt never asks for CSV, and a pasted CSV would
  need a format picker.

ADR 0014 §1 stands: adapters still take a `File`. Paste is a second way of
producing one.

### 5. What the preamble says

The wording is the build's. It must state:

1. **The job:** the images are FM screenshots of one club's squad. Return one
   JSON array in the format below, in a single fenced block, with no other text.
2. **One player, one object.** A player seen in several screenshots (a scrolled
   list, the squad view and the lineup) is merged, never repeated. A repeat
   would trip ADR 0014's `collision` on every overlap.
3. **Only what is visible.** Never fill a field from knowledge of the real
   player.
4. **What can't be read is left out**, except the required fields (positions,
   current ability stars and scale, potential floor and ceiling), which get a
   **best reading**. A missing player is invisible on review, and a wrong
   rating is not.
5. **No notes.** Unknown keys are errors and nothing may sit outside the block,
   not even a caveat.
6. **Which screens help:** the squad view with as many of the format's columns
   as the user shows, the starting lineup for `selected_slot`, and optionally
   the registration screen for `counts_as_foreign`. It works with any subset.

### 6. Checked at import time, and by one manual trial

- **No automated model eval and no committed screenshot fixtures.** A real
  model call in CI costs money per run, needs a key and is non-deterministic.
  The decoder, Group A and the review screen already check every file, and
  ADR 0008 says screenshot ability cannot be trusted anyway.
- **One manual trial gates the preamble**: before it ships, and whenever it
  changes, the author runs it on real screenshots of a squad and its lineup
  and confirms the result imports. This is acceptance criteria on the build
  ticket, not CI.

## Consequences

- ADR 0020's node-mode suite gains the containment test. A package bump that
  changes the format document is the only thing that should ever fail it.
- The import screen has three inputs: the file picker, Paste and Copy prompt.
  ADR 0016's review screen is unchanged; both inputs end in the same review.
- A short "how to import from FM" line on `/import` (screenshot → AI with the
  prompt → paste or pick the result) is copy for the build.
- If the preamble starts breaking repeatedly, a committed fixture for re-running
  by hand is the next step. Nothing records it until then.
