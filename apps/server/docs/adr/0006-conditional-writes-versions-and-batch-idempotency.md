# ADR 0006 — Conditional writes, row versions and batch idempotency

Status: Accepted
Date: 2026-11-08
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/09-upsert-and-last-write-wins.md`
Builds on: ADR 0001 and ADR 0002. **Amends both**: see *Amendments*.

## Context

The design note settled the sync *policy* and left the *mechanism* open:

- **Last write wins, per entity, on the server's clock.** A stale device must
  never discard everything done elsewhere, only the records it actually touched.
  Client clocks are never trusted.
- **Every record carries a client-generated UUID**, so an upload is an upsert
  and the same save pushed twice updates itself instead of appearing twice.

Read literally, "last write wins on the server's clock" means **arrival
order**: the server stamps `now()` and every write applies. That has no notion
of a stale write. A browser tab left open since Tuesday that edits a player's
rating silently overwrites the edit you made this morning on the desktop, and
the client never learns that anything was lost, because nothing was ever
refused. ADRs 0001 and 0002 also left a gap: with client UUIDs and upserts, a
row deleted on one device comes back from a stale device unless something stops
it.

## Decision

### "Last write wins" means a conditional write per entity

A write to an existing row carries the **base version**: the `version` the
client last received from the server for that row. The write applies only if
the row is still at that version. Otherwise it is refused, and the server's
current row is returned so the client converges on it.

The server's clock is still the only clock. The client only echoes a value the
server issued. Per entity this is really *first* write wins: a stale device
loses on the rows it touched instead of overwriting newer work. That is the
note's intent ("a stale device must never discard everything done elsewhere"),
applied to the touched rows too. It is not the deferred merge resolution,
because it detects and reports conflicts and never merges.

### The token is a `version bigint`, not `updated_at`

Every entity table gets `version bigint not null default 1`. One trigger
function, fired `before insert or update`, owns both server-set columns:

```sql
create function set_row_version() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
  else
    new.version := old.version + 1;
  end if;
  new.updated_at := now();
  return new;
end $$;
```

`updated_at` is **display-only**. Nothing compares it. Rejected as the token:

- **`updated_at`.** Postgres keeps microseconds and a JavaScript `Date` keeps
  milliseconds. Once anything parses the echoed value into a `Date` (Zod date
  coercion in the shared package would), equality fails and every write reports
  a conflict. Also, `now()` is when the transaction started, so a transaction
  that commits later can stamp an earlier time, which makes ordering
  comparisons on it unsafe.
- **`xmin`.** An internal transaction id that changes under maintenance, dumps
  and restores.

Firing on `insert` as well as `update` closes a gap in ADR 0001's trigger. As
specified there it fired only on update, so a client could supply its own
`updated_at` on insert. Now both columns are overwritten on every write.

### A batch is one user action, applied atomically, scoped to one save

The client sends one batch per user action (Advance Season, a player edit with
its position set, an import's valid rows), each batch belonging to a single
save. The batch runs in one transaction. **If any row is stale or gone, the
whole batch is refused and nothing applies.** If the server's re-validation
against the shared package fails, the whole batch is refused too. The client
validated first, so a failure here means a buggy or tampered client.

Partial application was rejected because a user action is one coherent intent.
Applying half of Advance Season (the new season inserted, the
`active_season_id` move refused) leaves a state nobody chose. The note's
guarantee holds under atomicity, since a refused write changes nothing.

Import's partial success is unaffected. ADR 0002 already puts rejection of bad
import rows in the shared module *before* the write, so the batch that reaches
the server holds only valid rows.

### No tombstones: create and update are told apart by the base version

| Operation | Carries a base version? | Row exists at base | Row exists, other version | Row missing |
| --- | --- | --- | --- | --- |
| Create | no | — | **stale** (current row returned) | inserted |
| Update | yes | applied | **stale** (current row returned) | **gone** |
| Delete | yes | deleted | **stale** (current row returned) | success (idempotent) |

A missing row with a base version was deleted elsewhere, so it is refused as
**gone** and never re-inserted. That covers cascades too: a stale update to a
depth slot whose player was deleted elsewhere comes back gone. Hard deletes stay
hard, which keeps the account-deletion cascade free of soft-deleted leftovers.

Tombstones (`deleted_at` on fifteen tables, filtered reads, a purge policy)
would only earn their cost for incremental pull, which is rejected below.

### Each batch carries an idempotency key

Without one, a retry conflicts with its own write. The batch commits and the
response is lost, so the retried updates carry a base version one behind and
the retried creates hit ids that now exist. The client mints a UUID per batch,
and the server records it in the same transaction as the writes:

```sql
create table applied_batches (
  user_id    uuid        not null,  -- FK to the user table, on delete cascade; see Consequences
  batch_id   uuid        not null,
  response   jsonb       not null,
  created_at timestamptz not null default now(),
  primary key (user_id, batch_id)
);
```

- The key is **claimed first** in the transaction. A concurrent duplicate blocks
  on the primary key, then finds the committed row and replays its stored
  response. A repeated key touches nothing.
- **Only applied batches are recorded.** A refused batch committed nothing, so a
  retry of it is simply refused again, with fresher current rows.
- **Purged lazily, not on a schedule.** Each batch's transaction also runs
  `delete from applied_batches where user_id = $1 and created_at < now() - interval '24 hours'`.
  No cron, Cloud Scheduler or `pg_cron`. An abandoned account's leftover rows
  are a few small rows, and account deletion removes them.

Rejected: comparing content (a column-by-column diff on every table that
misreads another device having written the same values), and having no retries
(every flaky request becomes a manual redo).

This is also what makes the sign-up upload safe to repeat: one save, one batch,
one key.

### Staleness is detected by a save-level revision; sync is a whole-save reload

The rules above protect stale *writes*. Stale *reads* remain: an old tab runs
depth-risk analysis on Tuesday's ratings and never edits anything, so nothing
is ever refused. A per-row version cannot order rows against each other and
deletes leave nothing to pull, so incremental pull is not possible without
reversing the tombstone decision. Instead:

```sql
create table save_revisions (
  save_id  uuid   primary key,
  user_id  uuid   not null,
  revision bigint not null default 0,
  foreign key (save_id, user_id) references saves (id, user_id) on delete cascade
);
```

Every committed batch bumps its save's revision in the same transaction, and
every batch response returns the new value. The client reloads the whole save
when:

- a cheap "is the save still at revision N?" check, made for example when the
  tab regains focus, says no, or
- a response's revision jumped by more than one, meaning another device wrote in
  between.

The bump is an `update ... set revision = revision + 1`, which also row-locks
the save's revision row, so **batches against one save serialize**.

The revision **cannot be a column on `saves`**. The version trigger would bump
`saves.version` on every batch, and a client's base version for its own save
row would go stale after each of its own writes.

## Consequences

- **Editing only a player's positions still issues an `UPDATE` on the player
  row.** `player_positions` has no version (ADR 0002), so the player's version
  guards the set. A `before update` trigger fires even when no value changes, so
  this bumps the version as intended.
- **The handler maps foreign-key violations to gone**, e.g. a create under a
  parent deleted elsewhere. It applies rows parent-first and deletes
  child-first, so the composite FKs of ADRs 0001/0002 never trip partway
  through a batch.
- **A create on an id owned by another user must not return that row.** With
  client UUIDs this means a malicious client, not a collision. Refuse the batch
  as invalid and return nothing about the existing row.
- **`applied_batches` and `save_revisions` are user-owned.** They take the same
  owner-only RLS shape as every other user table (ticket 08). Their user
  foreign key points at whatever user table the identity provider decision
  leaves us. If users end up outside Postgres, `applied_batches` joins the rows
  covered by ticket 26 (the replacement for the on-delete cascade).
- **One write is cross-save: switching the active save.** `saves.is_active` is
  held to one per user by a partial unique index, so a switch touches two save
  rows, which the one-save batch scope cannot express. How the switch is exposed
  and whether it is conditional is left to ticket 12 (the API endpoint
  surface).
- **The wire shape of a refusal belongs to ticket 12.** This ADR fixes what it
  must carry:
  - applied or refused, and the batch key;
  - on refusal, each conflicting row tagged `stale` or `gone`, with the
    server's current row for `stale`;
  - on success, each written row's new `version` and the save's new `revision`.
- **JSON import must mint fresh UUIDs.** Re-importing an export into the same
  account would otherwise hit the original save's ids as stale creates. The note
  says import always creates a *new* save, so this follows. Ticket 10 inherits
  it.
- **The design note's "last write wins" call is amended** to say conditional
  per-entity writes, dated 2026-11-08, along with the matching shared invariant
  in the glossary.
- **Nothing was applied.** This effort produces decisions.

## Amendments

- **ADR 0001 and ADR 0002.** Every table that carries `updated_at` also gets
  `version bigint not null default 1`. The "`before update` trigger forcing
  `updated_at = now()`" both ADRs reference becomes `set_row_version()` above,
  fired `before insert or update`. `player_positions` and the six reference
  tables remain without either column.
- **ADR 0001.** `save_revisions` is added as a one-to-one child of `saves`,
  following the composite `(id, user_id)` FK pattern.

## Amended by

- **ADR 0033 (applyBatch judges the end state before any SQL)**: foreign-key
  violations are no longer mapped to `gone`. A create under a parent deleted
  elsewhere fails Group B as `missing_parent`, `422`, as the local store answers
  it. A create on the caller's own row in another save is `stale`.
