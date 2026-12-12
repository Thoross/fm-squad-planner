# ADR 0021 — The registration counter: foreign as FM reports it, one registered squad

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/31-registration-counter-foreign-status.md`
Related: ADR 0001 (one home per rule; the shared package owns the schema),
ADR 0005 (the one select), ADR 0006 (the one create form), ADR 0009 (the
`activeSave` singleton), ADR 0012 (depth risk, *available cover*), ADR 0014
(the import pipeline), ADR 0017 (JSON export), ADR 0018 (squad statistics);
roadmap item 5 (the league registration-rules library)

## Context

The design note's *Registration counter* is a v1 feature: a squad maximum, a
foreign player limit, homegrown minimums in nation and at club, and loan caps,
with include/exclude toggles for U21, U18, loaned-out, youth-contract and
amateur-contract players. The settings are per season. The shared package's
`seasonSchema` already stores all of them: six nullable limits and five
`counts_*` booleans that default to `true`.

Nothing says who is foreign. While working ADR 0018 the author ruled that
foreignness is a **league rule**, not a property of a nation or a club. Spain
counts non-EU players, and England counts players outside the UK under its
work-permit rules. The library that would encode those rules is roadmap item 5.
It is out of scope here, and the data model must not assume how it ships.

A player stores one `nationality`, a whole-number `age` and no date of birth.

## Decision

### 1. Foreign is a per-player flag, copied from FM

`players.counts_as_foreign` is a **nullable boolean, default `null`**. It
records whether the player takes up a place under the league's foreign player
limit, **as FM reports it**. It is not derived from nationality.

- **It stays generic.** FM's per-league meaning (non-EU, foreign, overseas) is
  not modelled. The flag means "FM counts this player against the limit".
- **`null` means unknown, and is never read as `false`.** Every existing and
  newly created player starts unknown. A squad nobody has filled in must not
  read as "0 foreign, within the limit".
- **The library pre-fills and the user wins.** When roadmap item 5 arrives it
  may propose a value from nationality and league. That is the same pattern the
  roadmap uses for limits, and the field assumes nothing about how the library
  ships.
- Players are club-scoped, so a journeyman move to another country starts with
  new player records. A club that changes between leagues with different rules
  inside one country is rare, and the user edits the flags.

Rejected:

- **A per-season set of domestic or exempt nations.** It breaks on dual
  citizenship (we store one nationality), on nations gained by naturalisation
  or residency, and on rules that aren't nation sets at all (work permits,
  Cotonou exemptions). FM has already applied the rule, so copying FM's answer
  is both cheaper and more correct.
- **No foreign count until the library exists.** It leaves a stored limit that
  is never measured.
- **A non-null boolean defaulting to `false`.** It reports false comfort.

### 2. One population: the registered squad

The toggles define a single population, and the squad max, foreign and
homegrown limits are measured against it. That is how the real rules behave:
an exempt under-21 is outside the squad list and outside its homegrown quota
too.

1. **Start** from the club's players with ownership `owned` or `on_loan`. Add
   `loaned_out` players only when `counts_loaned_out` is on.
2. **Exclude** a player when `counts_u21` is off and age < 21, when
   `counts_u18` is off and age < 18, when `counts_youth_contract` is off and
   the contract is `youth`, and when `counts_amateur_contract` is off and the
   contract is `amateur`. A player can be exempt for several reasons, and all
   of them are reported.
3. **Measure:**

   | Limit                  | Counted over the registered squad                     |
   | ---------------------- | ----------------------------------------------------- |
   | `squad_max`            | its size                                              |
   | `foreign_player_max`   | `counts_as_foreign = true`, with `null` as unknown    |
   | `homegrown_club_min`   | `trained_at_club`                                     |
   | `homegrown_nation_min` | `trained_at_club` + `trained_in_country`              |

   Club-trained players count toward the nation minimum too, as FM and UEFA
   count them.

4. **The loan caps sit outside the toggles.** `loaned_in_max` counts `on_loan`
   players and `loaned_out_max` counts `loaned_out` players, both over the
   whole club.
5. **A null age is counted.** When an age toggle is off and a player's age is
   unknown, the exemption can't be shown, so the player stays counted and is
   reported as *counted with unknown age*. Overcounting a limit is the safe
   mistake.
6. **The stored age is used as-is.** FM's real cutoffs go by birth date
   relative to a season date. That precision waits until birth dates are
   stored.

### 3. A pure function over the active club and the active season

`src/lib/registration/` exports `registration(players, season)`, a pure
TypeScript function with no Svelte and no storage access. It is client-only,
because the server has no use for it. It is held as one `$derived` on
`activeSave` over the active club's players and the **active season**, next to
squad statistics (ADR 0018 §1). The UI only renders.

- **Active season only.** The squad has no history, so measuring today's squad
  against a past season's limits would be a fiction. Past seasons keep their
  limits readable in their settings, but get no counter.

The return type, in outline:

```ts
type LimitStatus = 'unset' | 'ok' | 'at' | 'over' | 'under' | 'maybe';

interface LimitCount {
	limit: number | null;
	count: number; // known
	unknown: number; // only the foreign limit can be non-zero
	status: LimitStatus;
}

interface Registration {
	squad: LimitCount;
	foreign: LimitCount;
	homegrown_club: LimitCount;
	homegrown_nation: LimitCount;
	loaned_in: LimitCount;
	loaned_out: LimitCount;
	registered: PlayerId[];
	exempt: { player_id: PlayerId; reasons: ExemptReason[] }[];
	unknown_age_counted: PlayerId[];
}

type ExemptReason = 'u21' | 'u18' | 'youth_contract' | 'amateur_contract' | 'loaned_out';
```

- `unset` applies when the limit is `null`. The count is still shown, but
  nothing is judged.
- `at` means exactly at a maximum, and `over` / `under` mean the limit is
  broken.
- `maybe` means the known count keeps the limit but known plus unknown would
  break it. `3 foreign · 2 unknown / 4` is `maybe`, not `ok`. This is what the
  nullable flag buys.

### 4. No foreign count in squad statistics

ADR 0018 §5 left room for one, and it stays out. "Foreign" is now defined
against a limit and the registered squad, so a second figure outside that
population would disagree with the counter. Squad statistics remains a
description of the squad with no rules applied. Its nationality counts already
answer "where are my players from".

### 5. Edited with the one select, filled by import

- The create form (ADR 0006) gains **Counts as foreign** beside homegrown
  status. It uses the select component (ADR 0005) with *Yes / No / Unknown*,
  defaulting to Unknown. It is not a checkbox, because a checkbox can't say
  unknown.
- **No bulk edit in v1.** The realistic way to fill twenty flags is the AI
  import from FM's registration screen.

### 6. The schema change ships in shared `0.4.0`

- **Shared package:** `counts_as_foreign: z.boolean().nullable().default(null)`
  on `playerFieldsSchema`. It joins `./import-format` as an optional column,
  with a `FIELD_GUIDE` entry (FM source: the league's registration screen, the
  column marking players who take a foreign or non-EU place; blank if not
  shown), an `EXAMPLE_ROWS` entry showing `true`, `false` and blank, the
  round-trip test and the regenerated `docs/import-format.md`. It ships in the
  same `0.4.0` as `selected_slot`, the DM/ST rename, CA-not-above-PA and the
  formation-size rule, so the player schema and the import format change once.
  Whether `WIRE_VERSION` moves is the release's to check.
- **Server:** a `counts_as_foreign boolean null` column and its drift test. No
  backfill, because `null` is the honest value for existing rows.
- **JSON export and import (ADR 0017)** carry it like any player field.

## Consequences

- The registration counter is unit-tested in Vitest node mode against plain
  fixtures, alongside depth risk and squad statistics.
- A new task, *Release counts_as_foreign in the shared package*, joins the
  `0.4.0` release tickets. It amends server DDL, so it is recorded on both
  maps.
- The glossary gains **Foreign (registration)**, and **Squad statistics** now
  says foreign counts belong to the registration counter.
- Where the counter renders, and how exempt players are shown, is still open.
  It is fog on the client map. No route in ADR 0009 names a registration view.
- When roadmap item 5 arrives, it pre-fills `counts_as_foreign` and the limits.
  Nothing here has to be migrated.
