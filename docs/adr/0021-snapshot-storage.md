# ADR 0021 — The snapshot is its own table holding one validated JSONB record

Status: Accepted
Date: 2026-11-13
Deciders: author + wayfinder session (`session_01MHzWAjkyKrL6SYxVBfBLGu`)
Ticket: `Server Issues/server-half/issues/34-snapshot-storage.md`
Builds on: ADR 0001 (the save spine; the snapshot as the only JSONB), ADR 0006
(row versions and the save-level revision), ADR 0009 (the batch carries
`snapshot` or `consume_snapshot`; Group B), ADR 0016 (one owner policy per
user table), ADR 0018 (the cascade; snapshots excluded from export), client
ADR 0004 (what a snapshot is and how long it lives).
**Amends ADR 0009**: see *Amendments*.

## Context

The design note fixed one snapshot per save, replaced by each Advance Season,
never synced and never migrated on sign-up. ADR 0009, as amended by client ADR
0004, fixed the endpoints: `GET …/snapshot`, and a batch that carries either
`snapshot: Snapshot` or `consume_snapshot: true`. Two things were left open:
where the record lives, and whether it counts toward the storage cap.

The open question was first framed around a large JSONB copy of the save.
Client ADR 0004 replaced that copy with a small typed record:

```ts
type Snapshot = {
  kind: 'advance_season';
  club_id: string;
  previous_season_id: string | null;
  created_season_id: string;
  aged_player_ids: string[];
  taken_at: string;
};
```

Group B bounds it: every id must name a row in the save. A 100-player club's
record comes to about 4 KB.

## Decision

### 1. Its own table, not a column on `saves`

```sql
create table snapshots (
  save_id  uuid primary key,
  user_id  uuid not null,
  record   jsonb not null,
  foreign key (save_id, user_id) references saves (id, user_id) on delete cascade
);
```

A column on `saves` would fire ADR 0006's version trigger on every Advance
Season and every undo. A concurrent edit to the save row would then fail with a
spurious conflict. This is the failure that moved `is_active` out to
`active_saves` (ADR 0009) and kept `revision` off `saves` (ADR 0006).

- **No `version` column.** A snapshot is only ever written inside a batch. The
  batch holds the `save_revisions` row lock, so snapshot writes against one
  save are already serialized. They bump the save's revision as any batch
  does.
- **Replacement is an upsert on `save_id`.** Consuming the snapshot deletes the
  row in the batch's transaction (ADR 0009).
- **RLS:** ADR 0016's `owner` policy and grants, like every user table. The
  composite FK stops a row from being attached to another user's save.
- **Read cost:** `listSaves` and `getSave` never touch the table. Only
  `GET …/snapshot` reads it, returning `record` as is, or `null`.
- **Deletion:** cascades from `saves`, so deleting a save or an account removes
  its snapshot (ADR 0018). Snapshots stay out of export.

### 2. One JSONB record, with no foreign keys into it

The record is stored as written: Group A validates its shape, and Group B
checks its ids against the save as the batch leaves it. It is not broken out
into FK columns:

- Each FK would need an on-delete rule. `cascade` on `created_season_id` would
  silently remove the undo, and `restrict` would stop the user deleting that
  season. Neither matches client ADR 0004, where restore copes with a deleted
  `previous_season_id`, and deleting an aged player leaves the snapshot alone.
- `aged_player_ids` is an array and could not carry FKs at all.
- The server validates, stores and returns the record. It never reads the
  record's fields to compute anything, so typed columns would buy nothing.

It remains the server's only JSONB (ADR 0001).

### 3. A batch that makes the snapshot moot must consume it

Under client ADR 0004 §6, a batch that deletes the snapshot's club or its
`created_season_id` also sets `consume_snapshot`. That rule is now a
**Group B rule**, not just client discipline:

- A batch that deletes the club named by the save's current snapshot, or the
  season named as its `created_season_id`, **without** `consume_snapshot: true`
  is refused with `422`. The rejection names the snapshot rule.
- The handler reads the snapshot row **only when the batch deletes a club or a
  season**, so ordinary batches pay nothing.
- Deleting an aged player or `previous_season_id` is still allowed, as client
  ADR 0004 says.
- **The rule lives in the shared package's Group B**, so the local store
  enforces it identically and the two adapters cannot drift.
- **Until the shared package ships it**, the server and the local store each
  hold a copy (server v1 ticket 11). Both name it the same way: a rejection on
  `snapshot` with rule `dangling_pointer`. It runs beside Group B, after the
  version check. Only `consume_snapshot` exempts a batch, so a batch taking a
  new snapshot is refused too if it deletes the current one's club or created
  season.

Rejected: trusting the client, which would leave a stale snapshot behind an
Undo that can only fail. Also rejected: dropping the snapshot on the server,
which has the server decide on the client's behalf and needs both adapters to
copy the behaviour.

### 4. The snapshot does not count toward the storage cap

The cap measures **save document bytes only**: the UTF-8 length of the save
document's JSON, the same figure `checkCapacity {bytes}` carries (ADR 0009). The
client can compute that from the document alone, so the advisory check and the
enforced cap measure the same thing. Group B and the body limit bound the
snapshot instead. Each save has at most one, and it is a few KB.

## Amendments

- **ADR 0009**, Group B: gains section 3's rule. A batch that deletes the
  snapshot's club or created season must carry `consume_snapshot`, or it gets
  `422`. The cap's measure, still undecided in 0009, is document bytes only,
  with snapshots excluded. Its figure stays with the storage-cap ticket.

## Consequences

- One more user-owned table under ADR 0016's policy and its CI RLS tests.
- The shared package gains a Group B rule. It ships in a package release, the
  server's pin moves with it, and client ticket work picks it up.
- The cap ticket (`35-storage-cap-and-body-limit`) measures document bytes
  only.
- A stale snapshot can no longer exist through a well-formed batch. If one
  somehow appears, the undo batch fails Group B, and nothing worse happens.

## Amended by

- **ADR 0022 (the storage cap)**: §4's measure is the server's own, the sum of
  `octet_length(row_to_json(t)::text)` over the account's save-document rows,
  measured in the transaction. Snapshots stay excluded. `checkCapacity {bytes}`
  is a close estimate of that figure, not the identical one.
