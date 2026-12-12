# ADR 0013 — The nation list is an ISO superset, frozen in the shared catalogue, drawn with SVG flags

Status: Accepted
Date: 2026-11-10
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/18-the-nation-list.md`
Related: ADR 0005 (the one select component), ADR 0006 (the one create form,
which sends no nationality until this settles), server ADR 0002 (squad
entities: the `countries` table), server ADR 0008 §9 (nationality is ISO, with
the four home nations from ISO 3166-2)

## Context

The nationality select needs a list, and nothing supplies one. The shared
package's `nationality` is `z.string().length(2)`, so England cannot pass. The
server's `countries` table is declared with `check (length(code) = 2)` and is
unseeded.

The **identity** of a nation is already decided by server ADR 0008 §9: an ISO
3166-1 alpha-2 code, except that England, Scotland, Wales and Northern Ireland
take their ISO 3166-2 codes (`GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR`), and Kosovo
takes `XK`. FM's three-letter codes were rejected as identity. This ADR does not
reopen that. It decides which nations exist, what they are called, where the
list lives and how a nation is drawn.

Nobody has transcribed FM's own nation list, and there is no public,
machine-readable copy of it.

## Decision

### 1. Which nations: a superset of FM's

The list is **every ISO 3166-1 alpha-2 code, plus `XK`, plus the four home
nations, minus `GB`**. That comes to about 252 entries, generated once and
frozen.

- It is a **superset** of FM's nations, so every nation FM has fits and nothing
  is transcribed from the game. FM26 and FM27 use the same list, and a
  difference between them can never reject an import.
- A few entries FM doesn't have (Antarctica, Bouvet Island) are the accepted
  cost.
- **`GB` is excluded.** FM has no United Kingdom nation, and keeping one would
  give an AI-converted import a wrong place to put an English player.

### 2. Names: frozen CLDR English, hand-fixed, with search aliases

Each nation has one English `name`, generated once from CLDR (what
`Intl.DisplayNames('en', { type: 'region' })` gives) and **frozen into the
file**. The name is never asked of the browser at runtime, because runtime
output varies by engine and the server seeds the same name.

- A handful are hand-fixed where CLDR reads oddly to a football fan:
  `Congo - Kinshasa` becomes `DR Congo`, `Congo - Brazzaville` becomes `Congo`,
  and `Palestinian Territories` becomes `Palestine`. The four home nations are
  named by hand.
- Each nation may carry **`aliases`**, which the one select's search also
  matches: `Ivory Coast`, `Turkey`, `Czech Republic`, `Holland`, `USA`, and
  similar. Aliases are client-only: they are not seeded and never matched on
  import.

Import matching uses the **code**, never the name (server ADR 0008), so names
and aliases only affect typing into the select.

### 3. A display-only short label: FIFA's trigramme

Each nation has a `short` label for dense views: **FIFA's trigramme** (`ENG`,
`SCO`, `WAL`, `NIR`, `BRA`, `GER`, `NED`) where FIFA has one, and the ISO
alpha-3 code otherwise (`ATA`). It is **display only**: never stored, never
matched, never sent. This doesn't revisit ADR 0008's rejection of FM's codes as
identity.

### 4. Where it lives: the shared package's `./catalogue`

- `nations.json` sits in the shared package's `./catalogue`, next to
  `fm26-roles.json`, and is the **source of record for both halves**. Local
  mode has it with no network.
- An accessor exports **`NATIONS`**: `{ code, name, short, aliases }`, in a
  stable order, plus a lookup by code.
- The **`nationality` validator becomes "one of the catalogue's codes"**,
  replacing `length(2)`. Its TypeScript type stays a plain (branded) string, not
  a union of 252 literals.
- The tighter validator rejects `GB` and anything else not in the list, so this
  ships as **package `0.3.0`**.
- The **server seeds `countries (code, name)` from the same file** and drops the
  `length(2)` check. `short` and `aliases` are not seeded.
- The import's **generated format document lists the valid codes**, so the
  client's AI prompt can quote them.

### 5. The flag: `flag-icons` SVGs, loaded lazily

Flags are drawn with the **`flag-icons`** package's SVGs (MIT; 7.6.0 checked,
with 271 flags covering every code above, including `gb-eng`, `gb-sct`,
`gb-wls`, `gb-nir` and `xk`).

- Each flag is a **separate asset, loaded on demand by code**, never bundled
  together. All of them come to about 2.6 MB, while a squad needs a dozen or
  so. Cloudflare (ADR 0011) caches each one, and once cached they work offline.
- The file name is the lower-cased code, which is already the package's naming
  (`gb-eng.svg`). No mapping table is needed.

**Rejected: emoji.** Windows draws no flag emoji at all and shows the letters
instead, and most FM players are on Windows. The England, Scotland and Wales tag
sequences fail on several other platforms, and Northern Ireland has no emoji
flag.

### 6. How a nation is shown

- **Selects and forms** show the flag with the full name.
- **Dense views** (the squad table and similar) show the flag with the `short`
  label. The full name is the tooltip and the accessible name.
- The flag image itself is decorative (`alt=""`). Text always carries the
  meaning, so the flag never stands alone.

## Consequences

- ADR 0006's create form can send nationality once package `0.3.0` is released.
  The select's options come from `NATIONS`.
- Building `nations.json` is an implementation task: generate it from CLDR and
  ISO, apply the hand fixes, add the trigrammes and the aliases. A test should
  assert every code has a flag file and that `GB` is absent.
- The server's seed for `countries` and its check change, recorded on the
  server map against squad entities.
- The squad-statistics "nationalities" surface groups by code and labels with
  `name`.
