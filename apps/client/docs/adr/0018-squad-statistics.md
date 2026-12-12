# ADR 0018 — Squad statistics are one pure value over the club's squad, and only `ratings/` averages ability

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Client Issues/client-half/issues/25-squad-statistics-module.md`
Related: ADR 0002 (logic sits above the storage interface), client ticket 03
(star rendering and the short text form, noted in `CONTEXT.md`), ADR 0009 (the
`activeSave` singleton, derived active club), ADR 0012 (depth risk; `ratings/`
is the only place that compares ability), ADR 0013 (the nation list)

## Context

The design note lists the squad statistics: age profile, average age, ability
averages, nationalities, playing-time breakdown and position-group coverage.
It fixes one rule: **averages are computed over first-team-scaled players only,
and youth-scaled players are reported as a separate count**. Layout is out of
scope. The rest is the builder's: where the module lives, which players count,
how a half-star average is shown, and what each statistic returns.

ADR 0012 already said that statistics must average and sort through
`src/lib/ratings/`, never over `current_ability_stars` directly.

Two facts surfaced while deciding:

- `players.playing_time` is a free `string | null`. FM's playing-time
  categories were never captured, and the server's `playing_time_categories`
  table is unseeded. A breakdown over free strings has no order and splits on
  spelling.
- Whether a player is **foreign** is a league rule, not a property of a nation
  or a club. Spain counts non-EU players, and England counts players outside
  the UK and its territories. No entity holds such a rule, so a statistic
  cannot answer it.

## Decision

### 1. One pure function over the club's squad

`src/lib/squad-stats/` exports `squadStats(slice): SquadStats`, a pure
TypeScript function with no Svelte and no storage access. A pure selector,
`squadSlice(save, club_id)`, builds the slice: that club's players, and the
active formation's positions for coverage.

- **Statistics describe a club's current squad.** They have no season
  dimension, because players belong to a club and the save holds no history.
  The function takes a `club_id`, but v1 only shows the active club.
- It is held as one `$derived` on the `activeSave` singleton, next to
  `activeClub` and the active formation's findings (ADR 0009, ADR 0012 §9). It
  is a full recompute each time, reading the live `$state` proxies without
  `$state.snapshot`. It is not six separate deriveds.
- It lives in this repo, not the shared package. The server has no use for it.

### 2. Who counts

The **population** is the players at the club: ownership `owned` or `on_loan`.

- **Loaned-out players are excluded from every statistic** and reported as one
  `loaned_out` count. They aren't in the squad you field this season. This
  matches *available cover* (ADR 0012 §3), so the statistics and the depth chart
  agree.
- **On-loan players are counted.**
- **Injured and long-term-absent players are counted.** Availability is
  temporary, and depth risk already raises absences.
- A **null field is never guessed**. A player with a null age or nationality is
  left out of that statistic and counted as unknown.

### 3. Ability averages: three figures over one group

`ratings/` owns them: `averageAbility(players)` returns
`{ count, youth_count, current, floor, ceiling }`.

- **All three averages are over the first-team-scaled players**, with the
  youth-scaled count beside them. Potential is always on the first-team scale,
  so it *could* be averaged over everyone. It isn't, because a CA average over
  18 players beside a PA average over 25 describes two groups and invites a
  false comparison.
- Each figure is the **unrounded mean of the stored values**, and is **`null`
  when `count` is 0**, never `NaN` or 0. A stored 0 counts as 0. Drawing 0 as
  0.5 is display only.
- **An average is drawn as stars, rounded to the nearest half with ties
  rounded up**, using the ordinary star component in its three sizes.
- The exact figure lives in the **short text form**, which is the accessible
  name and shows on hover and focus: `avg 3.3 · 18 players`.
- The rounding and the text form are both functions in `ratings/`, and
  components never round.

### 4. Age

- **Average age is over every player in the population with a known age**,
  youth included, because age has no scale. It is unrounded and shown to one
  decimal, and `null` if no age is known. `unknown_age` counts the rest.
- **The age profile is a count per exact age**, from the youngest to the oldest
  present with gaps as 0, and each count is split by scale (`first_team`,
  `youth`) so it can be drawn gold and grey. It is **not pre-banded**. The
  thresholds that matter here are depth risk's, and the module adds no third
  set of cut-offs.

### 5. Nationalities, and no foreign split

- A count per nation code, `{ code, count }`, ordered by count descending and
  then by nation name, plus `unknown_nationality`. There are no names or flags
  in the output: components look them up from `NATIONS` and `flag-icons` (ADR
  0013).
- **There is no foreign/domestic split.** Foreignness is a league rule. Adding
  a club nation was considered and withdrawn, because it encodes the wrong
  rule. How the registration counter learns who is foreign is its own ticket.
  If that produces a per-player or per-season status, a foreign count may join
  the statistics then.

### 6. Playing time

- A count per playing-time category **in FM's order**, with zeros included so
  the shape is stable, plus an `unset` count. Youth players are included.
- This is specified against a **vocabulary that doesn't exist yet**: FM26's
  categories are captured and released as an ordered array in the shared
  package, with `playing_time` becoming that enum. The statistic is built after
  that release and never groups raw strings.

### 7. Position-group coverage

Coverage is **squad-wide**, not formation-bound. The depth chart and depth risk
already cover the formation.

- **All 10 catalogue position groups, always, in catalogue order**, so a zero
  shows.
- Per group: **`covering`**, the players with any position in the group, and
  **`natural`**, the players whose `best_position` maps to it. Both are split
  by scale. A player counts in every group they cover, so groups sum past the
  headcount. This is coverage, not squad size.
- **`in_active_formation`** marks the groups the active formation uses, so a
  zero in an unused group isn't read as a hole. A club with no active formation
  gets `false` throughout. This is the only use of the formation.

### 8. The value

```ts
type Split = { first_team: number; youth: number };

type SquadStats = {
  headcount: {
    total: number;        // owned + on_loan
    first_team: number;
    youth: number;
    on_loan: number;      // included in total
    loaned_out: number;   // excluded from everything
  };
  ability: {
    count: number;
    youth_count: number;
    current: number | null; // unrounded
    floor: number | null;
    ceiling: number | null;
  };
  age: {
    average: number | null; // over known ages, unrounded
    unknown_age: number;
    profile: { age: number; first_team: number; youth: number }[];
  };
  nationalities: {
    entries: { code: NationCode; count: number }[];
    unknown_nationality: number;
  };
  playing_time: {
    entries: { category: PlayingTime; count: number }[]; // FM's order
    unset: number;
  };
  coverage: {
    group: PositionGroup;
    covering: Split;
    natural: Split;
    in_active_formation: boolean;
  }[];
};
```

The value contains no display strings and no rounding. **Squad size against
`squad_max` is not a statistic**: it belongs to the registration counter, whose
toggles decide who counts.

## Rejected

- **Counting loaned-out players.** It describes what you own rather than the
  squad you field, and it would disagree with available cover.
- **Averaging potential over every player.** Two populations side by side read
  as one comparison.
- **One-decimal text in place of stars.** This was the session's first
  recommendation, and the author overruled it: the average draws as stars. The
  exact figure survives in the text form.
- **Fractional star fills.** They are exact, but they add a fill the design
  system doesn't have, and they are unreadable at 12–14px.
- **Fixed age bands in the module.** They are arbitrary, and the histogram
  already shows the thresholds that matter.
- **A club nation for a foreign count.** Foreignness is a league rule.
- **Grouping raw playing-time strings now.** They have no order, and spelling
  splits a category.
- **Formation-bound coverage.** It duplicates the depth chart.

## Consequences

- Statistics are unit-tested in Vitest node mode against plain fixtures.
- `ratings/` gains `averageAbility`, a half-step rounding function and the
  average's text form, next to ADR 0012's comparators.
- The playing-time statistic waits on the vocabulary's release.
- The glossary gains **Squad statistics**.
