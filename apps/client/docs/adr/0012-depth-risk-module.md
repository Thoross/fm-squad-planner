# ADR 0012 — Depth risk is a pure function over one formation, and only `ratings/` compares ability

Status: Accepted
Date: 2026-11-10
Deciders: author + wayfinder session (`session_01MHzWAmHQhB2mYQJ8WcvWuU`)
Ticket: `Client Issues/client-half/issues/17-depth-risk-module.md`
Related: ADR 0002 (storage interface: logic sits above it, over the in-memory
save), ADR 0007 (depth-slot assignment: ranks have no gaps), ADR 0009 (the
`activeSave` singleton, derived active club)

## Context

The design note's *Depth risk analysis* fixes the rules and the thresholds, and
those are not reopened here. It says the thresholds are constants in one module,
that the analysis is evaluated per active formation, and that the drop-off rule
**never fires across a first-team/youth scale boundary**. Instead the app says
the backup is youth-scaled and not directly comparable.

It leaves the builder several things: where the module lives, what it takes as
input, who "the best backup" is, how the rules combine, what to do with an
unknown age, what a finding looks like, and how the analysis runs reactively.
ADR 0002 already put logic above the storage interface, over the in-memory
save, so the module never touches storage.

## Decision

### 1. A pure function in the client, over one formation's slice

`src/lib/depth-risk/` exports a pure TypeScript function with no Svelte and no
storage access. Its input is **one formation's slice**: the formation's
positions, their depth slots, and the club's players. It does not take the whole
`LoadedSave`, so a test is a plain fixture. A pure selector,
`formationSlice(save, formation_id)`, builds the slice. The thresholds (30, 33
for the `Goalkeeper` group, 26, 1.5★) are named constants in that module.

It lives in **this repo, not the shared package**. The server has no use for it,
and it isn't validation. In the package, every rule change would cost a release.
If that ever changes, moving it is an import change.

### 2. `src/lib/ratings/` is the only place that compares current ability

- `compareCurrentAbility(a, b)` returns `{ comparable: true, difference }` or
  `{ comparable: false }`. A caller can't get a number without first handling
  the cross-scale case.
- `byCurrentAbility` is a sort comparator that groups by scale, first-team
  above youth, and then by stars. That is the note's "sorting groups by scale".

Depth risk uses both. Squad statistics and squad sorting will use them later.
No component reads `current_ability_scale` to decide what a finding means.

### 3. Who counts, and the best backup

The players **in a position** are the ones with a depth slot in that formation
position. Rank 1 is the **first choice**.

- **Available cover** is a player whose ownership is not `loaned_out`. A
  player on loan to this club (`on_loan`) is available cover. Injury doesn't
  affect cover, as the note defines it.
- The **backups** are the other players in the position who are available
  cover, at any rank, not only rank 2.
- The **best backup** is the first backup when sorted by `byCurrentAbility`.
- The 1.5★ drop-off test runs only when `compareCurrentAbility` says the two
  are comparable.
- If the first choice is first-team-scaled and the best backup is youth-scaled,
  the result is a `backup_not_comparable` **note**.
- If the first choice is youth-scaled and a first-team backup exists, the
  result is **nothing**. A first-team player behind a youth starter isn't a
  depth risk.

### 4. How the rules combine for one formation position

- A **critical** finding (`no_players`, `all_loaned_out`) **replaces every
  warning** for that position, so the position gets exactly one finding.
- Otherwise **every warning that applies** is emitted.
- One exception: when the first choice is **loaned out**, the drop-off check
  (and with it `backup_not_comparable`) is skipped. The first-choice warning
  already covers it. An **injured** first choice still gets the drop-off check,
  because the gap still matters when they're back.
- `first_choice_unavailable` covers `loaned_out`, `injured` and
  `long_term_absent`. When a player is both loaned out and injured, the reason
  recorded is `loaned_out`.

### 5. Succession with unknown ages

- If the first choice's `age` is null, `no_successor` doesn't fire.
- A backup whose `age` is null is **not** a successor.
- A **loaned-out** player aged 26 or under **is** a successor. Succession is
  long-term, and loaning a youngster out to develop is the usual reason for the
  loan. This is the one rule where loaned-out players count, which differs from
  available cover on purpose.

### 6. The configured depth is ignored

`formation_positions.depth` only says how many slots the chart draws. A
position with depth 1 and nobody behind the starter still gets `no_backup`. A
club with no active formation gets no findings, and that isn't an error.

### 7. A finding is typed data, keyed by position and kind

```ts
type Finding =
  | { severity: 'critical'; kind: 'no_players' }
  | { severity: 'critical'; kind: 'all_loaned_out' }
  | { severity: 'warning'; kind: 'no_backup'; player_id; loaned_out_count }
  | { severity: 'warning'; kind: 'first_choice_unavailable'; player_id;
      reason: 'loaned_out' | 'injured' | 'long_term_absent' }
  | { severity: 'warning'; kind: 'no_successor'; player_id; age; threshold }
  | { severity: 'warning'; kind: 'ability_drop_off'; player_id; backup_id;
      difference }
  | { severity: 'note'; kind: 'backup_not_comparable'; player_id; backup_id };
// every variant also carries: key, formation_position_id
```

- Players are referenced **by id**, and positions by `formation_position_id`.
- There are **no display strings**. The copy lives in components, which look
  up names from the save.
- `note` is a third severity because the note says the app *states* this, not
  that it warns.
- `key` is `${formation_position_id}:${kind}`, which is unique because a kind
  appears at most once per position.
- The function returns a **flat array** ordered by the formation position's
  `sort_order`, then by severity (critical, warning, note). A
  `groupByPosition` helper serves the chart.

### 8. Which formation is analysed

- The **depth chart shows findings for whichever formation tab is open**. That
  lets you ask "what if I switched to 4-4-2?", which is the reason to keep
  several charts.
- **Summaries outside the chart use the active formation**
  (`clubs.active_formation_id`), which is the glossary's "evaluated against the
  active formation".

### 9. A full recompute in `$derived`

- The active formation's findings are a `$derived` on the `activeSave`
  singleton, next to `activeClub` (ADR 0009), so any screen can read them.
- The viewed tab's findings are a `$derived` local to the depth-chart screen.
- `formationSlice` reads the live `$state` proxies directly. It **doesn't use
  `$state.snapshot`**, which can silently return a partial snapshot (ticket
  04).
- The output is new plain objects each time, so it doesn't matter that derived
  values aren't proxied.
- There is no memoising and no incremental update. At FM sizes (at most 24
  positions, a few ranks each, around 100 players, one id lookup `Map`), a run
  is well under a millisecond. Optimising waits for profiling.

## Rejected

- **The shared package.** The server has no consumer, and every rule tweak would
  cost a release.
- **Taking the whole `LoadedSave`.** It's less wiring for callers, but every
  test would need a whole save, and analysing the viewed tab would mean
  pretending it's the active formation.
- **A comparison private to depth risk.** Squad statistics and sorting need the
  same scale rule, and two helpers would drift.
- **Findings that carry raw scales for the UI to interpret.** That would put the
  scale rule in every component.
- **Rank 2 as the only backup.** A better player at rank 3 is still cover.
- **Emitting every true finding, or only the worst.** The first stacks
  redundant warnings under a critical one. The second hides independent
  warnings, such as an injured, ageing first choice.
- **`no_backup` silenced at depth 1.** A single slot with nobody behind it is
  the risk the tool exists to show.
- **Module-owned copy.** It mixes wording into rule code. Components already
  own copy everywhere else.

## Consequences

- Depth risk is unit-tested in Vitest node mode against plain fixtures. It needs
  no browser and no storage.
- `src/lib/ratings/` exists before squad statistics does. Statistics must
  average and sort through it, never over `current_ability_stars` directly.
- The glossary gains **Depth risk** and **Available cover**. The finding shape
  is client-only and is noted in `CONTEXT.md`.
