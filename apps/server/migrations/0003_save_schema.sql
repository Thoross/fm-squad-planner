-- The whole save document graph, its bookkeeping and the catalogue's tables
-- (server v1 ticket 05). The DDL is the answers of server-half tickets 05 and
-- 07, as amended by later ADRs:
--
--   ADR 0001  the spine: saves, clubs, seasons
--   ADR 0002  the squad tables and the six catalogue tables
--   ADR 0006  version, set_row_version(), applied_batches, save_revisions
--   ADR 0009  active_saves replaces saves.is_active and its partial index
--   ADR 0010  applied_batches.request_hash
--   ADR 0014  users (migration 0001) replaces auth.users
--   ADR 0016  RLS forced everywhere, the owner policy, the grants
--   ADR 0021  snapshots
--   client ADR 0013  countries holds nations.json's codes, so no length check
--   client ADR 0021  players.counts_as_foreign
--   client ADR 0023  transfer_plan_targets.name is nullable
--   client ADR 0030  transfer_plan_targets.expected_wage_* (migration 0012)
--
-- The catalogue's rows are seeded by 0004, generated from the shared package.
--
-- The CHECK spellings of the closed vocabularies must match the shared
-- package's VOCABULARIES and its committed DDL fixture
-- (test/fixtures/ddl-vocabularies.sql in fm-squad-planner-shared).
-- specs/db/schema.test.ts compares the live constraints with the package.

-- btree_gist gives uuid a GiST operator class, for the season-overlap
-- exclusion. It goes in its own schema: installed into public, its functions
-- would be executable by PUBLIC and fail the catalog lints. A default operator
-- class is found by type, not through search_path, so nothing else needs it.
create schema if not exists extensions;
revoke all on schema extensions from public;
create extension if not exists btree_gist schema extensions;

-- The two server-set columns (ADR 0006). Fires before insert and update, so a
-- client-supplied version or updated_at never survives a write. A trigger
-- function needs no EXECUTE grant to fire.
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

revoke execute on function set_row_version() from public;

-- ---------------------------------------------------------------------------
-- The catalogue (ADR 0002): natural keys, no user_id, read-only to app.

create table position_groups (
  name       text primary key,
  sort_order integer not null default 0
);

create table slot_codes (
  code           text primary key,
  position_group text not null references position_groups (name),
  sort_order     integer not null default 0,
  unique (code, position_group)
);

create table in_possession_roles (
  position_group text not null references position_groups (name),
  name           text not null,
  primary key (position_group, name)
);

create table out_of_possession_roles (
  position_group text not null references position_groups (name),
  name           text not null,
  primary key (position_group, name)
);

create table playing_time_categories (
  code       text primary key,
  label      text not null,
  sort_order integer not null default 0
);

create table countries (
  code text primary key,
  name text not null
);

-- ---------------------------------------------------------------------------
-- The spine (ADR 0001). Client-generated primary keys have no default.

create table saves (
  id               uuid primary key,
  user_id          uuid not null references users (id) on delete cascade,
  manager_name     text not null check (length(btrim(manager_name)) > 0),
  save_type        text not null check (save_type in ('single_club','journeyman')),
  game_label       text not null check (game_label in ('FM26','FM27')),
  active_club_id   uuid,
  display_currency text not null default 'GBP' check (length(display_currency) = 3),
  version          bigint not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, user_id)
);

create table clubs (
  id                  uuid primary key,
  save_id             uuid not null,
  user_id             uuid not null,
  name                text not null check (length(btrim(name)) > 0),
  league_name         text,
  tenure_start        date not null,
  tenure_end          date,
  active_season_id    uuid,
  active_formation_id uuid,
  version             bigint not null default 1,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (save_id, user_id) references saves (id, user_id) on delete cascade,
  unique (id, save_id),
  unique (id, user_id),
  check (tenure_end is null or tenure_end >= tenure_start)
);

create table seasons (
  id          uuid primary key,
  club_id     uuid not null,
  user_id     uuid not null,
  label       text not null check (length(btrim(label)) > 0),
  start_date  date not null,
  end_date    date not null,
  league_name text,

  wage_budget        numeric(14,2) check (wage_budget >= 0),
  wage_budget_period text check (wage_budget_period in ('per_week','per_annum')),

  squad_max            integer check (squad_max >= 0),
  foreign_player_max   integer check (foreign_player_max >= 0),
  homegrown_nation_min integer check (homegrown_nation_min >= 0),
  homegrown_club_min   integer check (homegrown_club_min >= 0),
  loaned_in_max        integer check (loaned_in_max >= 0),
  loaned_out_max       integer check (loaned_out_max >= 0),

  counts_u21              boolean not null default true,
  counts_u18              boolean not null default true,
  counts_loaned_out       boolean not null default true,
  counts_youth_contract   boolean not null default true,
  counts_amateur_contract boolean not null default true,

  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  foreign key (club_id, user_id) references clubs (id, user_id) on delete cascade,
  unique (id, club_id),
  unique (id, user_id),
  check (end_date >= start_date),
  check ((wage_budget is null) = (wage_budget_period is null)),
  constraint seasons_no_overlap exclude using gist (
    club_id with =,
    daterange(start_date, end_date, '[]') with &&
  )
);

-- The pointers' composite FKs include the table's own primary key, so only
-- the column-list form of set null is correct (Postgres 15+).
alter table saves add constraint saves_active_club_fk
  foreign key (active_club_id, id) references clubs (id, save_id)
  on delete set null (active_club_id);

alter table clubs add constraint clubs_active_season_fk
  foreign key (active_season_id, id) references seasons (id, club_id)
  on delete set null (active_season_id);

-- ---------------------------------------------------------------------------
-- The squad (ADR 0002). user_id and club_id are pinned by composite FKs, and
-- no formation-side table has an FK into players.

create table players (
  id       uuid primary key,
  club_id  uuid not null,
  user_id  uuid not null,
  name     text not null check (length(btrim(name)) > 0),
  age      smallint check (age between 14 and 50),
  nationality   text references countries (code),
  best_position text references slot_codes (code),
  best_role     text,

  current_ability_stars numeric(2,1) not null
    check (current_ability_stars between 0 and 5
           and current_ability_stars * 2 = trunc(current_ability_stars * 2)),
  current_ability_scale text not null
    check (current_ability_scale in ('first_team','youth')),
  potential_floor numeric(2,1) not null
    check (potential_floor between 0 and 5
           and potential_floor * 2 = trunc(potential_floor * 2)),
  potential_ceiling numeric(2,1) not null
    check (potential_ceiling between 0 and 5
           and potential_ceiling * 2 = trunc(potential_ceiling * 2)),

  contract_expiry date,
  contract_type   text not null default 'full_time'
    check (contract_type in ('youth','amateur','part_time','full_time')),
  playing_time    text references playing_time_categories (code),
  ownership       text not null default 'owned'
    check (ownership in ('owned','on_loan','loaned_out')),
  homegrown_status text not null default 'none'
    check (homegrown_status in ('trained_at_club','trained_in_country','none')),
  counts_as_foreign boolean,
  availability     text not null default 'available'
    check (availability in ('available','injured','long_term_absent')),
  availability_note text,

  transfer_value_low  numeric(14,2) check (transfer_value_low  >= 0),
  transfer_value_high numeric(14,2) check (transfer_value_high >= 0),
  wage_amount numeric(14,2) check (wage_amount >= 0),
  wage_period text check (wage_period in ('per_week','per_annum')),

  hierarchy text not null default 'other'
    check (hierarchy in ('team_leader','highly_influential','influential','other')),
  notes      text,
  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  foreign key (club_id, user_id) references clubs (id, user_id) on delete cascade,
  unique (id, club_id),
  unique (id, user_id),
  check (potential_ceiling >= potential_floor),
  check ((transfer_value_low is null) = (transfer_value_high is null)),
  check (transfer_value_high >= transfer_value_low),
  check ((wage_amount is null) = (wage_period is null))
);

-- Set membership, not an entity: no uuid, no version, no updated_at.
create table player_positions (
  player_id uuid not null,
  slot_code text not null references slot_codes (code),
  club_id   uuid not null,
  user_id   uuid not null,
  primary key (player_id, slot_code),
  foreign key (player_id, club_id) references players (id, club_id) on delete cascade,
  foreign key (club_id, user_id)   references clubs (id, user_id) on delete cascade
);

create table formations (
  id         uuid primary key,
  club_id    uuid not null,
  user_id    uuid not null,
  name       text not null check (length(btrim(name)) > 0),
  sort_order integer not null default 0,
  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (club_id, user_id) references clubs (id, user_id) on delete cascade,
  unique (id, club_id),
  unique (id, user_id)
);

alter table clubs add constraint clubs_active_formation_fk
  foreign key (active_formation_id, id) references formations (id, club_id)
  on delete set null (active_formation_id);

create table formation_positions (
  id             uuid primary key,
  formation_id   uuid not null,
  club_id        uuid not null,
  user_id        uuid not null,
  slot_code      text not null,
  position_group text not null,
  depth          smallint not null default 2 check (depth between 1 and 10),
  in_possession_role     text,
  out_of_possession_role text,
  sort_order     integer not null default 0,
  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  foreign key (formation_id, club_id) references formations (id, club_id) on delete cascade,
  foreign key (club_id, user_id)      references clubs (id, user_id) on delete cascade,
  foreign key (slot_code, position_group) references slot_codes (code, position_group),
  foreign key (position_group, in_possession_role)
    references in_possession_roles (position_group, name),
  foreign key (position_group, out_of_possession_role)
    references out_of_possession_roles (position_group, name),
  unique (id, club_id),
  unique (formation_id, slot_code)
);

-- A row is a filled slot. An empty slot is the absence of a row.
create table depth_slots (
  id                    uuid primary key,
  formation_position_id uuid not null,
  player_id             uuid not null,
  club_id               uuid not null,
  user_id               uuid not null,
  rank                  smallint not null check (rank >= 1),
  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (formation_position_id, club_id)
    references formation_positions (id, club_id) on delete cascade,
  foreign key (player_id, club_id) references players (id, club_id) on delete cascade,
  foreign key (club_id, user_id)   references clubs (id, user_id) on delete cascade,
  unique (formation_position_id, rank),
  unique (formation_position_id, player_id)
);

create table transfer_plans (
  id         uuid primary key,
  season_id  uuid not null,
  club_id    uuid not null,
  user_id    uuid not null,
  notes      text,
  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (season_id, club_id) references seasons (id, club_id) on delete cascade,
  foreign key (club_id, user_id)   references clubs (id, user_id) on delete cascade,
  unique (season_id),
  unique (id, club_id)
);

create table transfer_plan_sales (
  id        uuid primary key,
  plan_id   uuid not null,
  player_id uuid not null,
  club_id   uuid not null,
  user_id   uuid not null,
  priority  text not null default 'medium' check (priority in ('high','medium','low')),
  notes     text,
  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (plan_id, club_id)   references transfer_plans (id, club_id) on delete cascade,
  foreign key (player_id, club_id) references players (id, club_id) on delete cascade,
  foreign key (club_id, user_id)   references clubs (id, user_id) on delete cascade,
  unique (plan_id, player_id)
);

create table transfer_plan_targets (
  id       uuid primary key,
  plan_id  uuid not null,
  club_id  uuid not null,
  user_id  uuid not null,
  name     text check (length(btrim(name)) > 0),
  position_group     text,
  in_possession_role text,
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  notes    text,
  signed_at        date,
  signed_player_id uuid,
  version    bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (plan_id, club_id) references transfer_plans (id, club_id) on delete cascade,
  foreign key (club_id, user_id) references clubs (id, user_id) on delete cascade,
  foreign key (position_group) references position_groups (name),
  foreign key (position_group, in_possession_role)
    references in_possession_roles (position_group, name),
  foreign key (signed_player_id, club_id) references players (id, club_id)
    on delete set null (signed_player_id),
  check (name is not null or position_group is not null),
  check (signed_player_id is null or signed_at is not null)
);

create unique index transfer_plan_targets_one_per_signed_player
  on transfer_plan_targets (signed_player_id) where signed_player_id is not null;

-- ---------------------------------------------------------------------------
-- Bookkeeping.

-- ADR 0006, with ADR 0010's request_hash (a SHA-256 of the canonical body).
create table applied_batches (
  user_id      uuid        not null references users (id) on delete cascade,
  batch_id     uuid        not null,
  request_hash bytea       not null check (octet_length(request_hash) = 32),
  response     jsonb       not null,
  created_at   timestamptz not null default now(),
  primary key (user_id, batch_id)
);

-- ADR 0006: one per save, bumped by every committed batch. Not a column on
-- saves, or the version trigger would move saves.version on every batch.
create table save_revisions (
  save_id  uuid   primary key,
  user_id  uuid   not null,
  revision bigint not null default 0,
  foreign key (save_id, user_id) references saves (id, user_id) on delete cascade
);

-- ADR 0009: one active save per user is the primary key.
create table active_saves (
  user_id uuid primary key references users (id) on delete cascade,
  save_id uuid not null,
  foreign key (save_id, user_id) references saves (id, user_id) on delete cascade
);

-- ADR 0021: the save's one undo record, and the server's only JSONB save data.
create table snapshots (
  save_id uuid primary key,
  user_id uuid not null,
  record  jsonb not null,
  foreign key (save_id, user_id) references saves (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Indexes.

create index clubs_save_id_idx                  on clubs (save_id);
create index clubs_user_id_idx                  on clubs (user_id);
create index seasons_club_id_idx                on seasons (club_id);
create index seasons_user_id_idx                on seasons (user_id);
create index players_club_id_idx                on players (club_id);
create index players_user_id_idx                on players (user_id);
create index player_positions_slot_code_idx     on player_positions (slot_code);
create index player_positions_user_id_idx       on player_positions (user_id);
create index formations_club_id_idx             on formations (club_id);
create index formations_user_id_idx             on formations (user_id);
create index formation_positions_formation_idx  on formation_positions (formation_id);
create index formation_positions_user_id_idx    on formation_positions (user_id);
create index depth_slots_position_idx           on depth_slots (formation_position_id);
create index depth_slots_player_idx             on depth_slots (player_id);
create index depth_slots_user_id_idx            on depth_slots (user_id);
create index transfer_plans_club_id_idx         on transfer_plans (club_id);
create index transfer_plans_user_id_idx         on transfer_plans (user_id);
create index transfer_plan_sales_plan_idx       on transfer_plan_sales (plan_id);
create index transfer_plan_sales_player_idx     on transfer_plan_sales (player_id);
create index transfer_plan_sales_user_id_idx    on transfer_plan_sales (user_id);
create index transfer_plan_targets_plan_idx     on transfer_plan_targets (plan_id);
create index transfer_plan_targets_user_id_idx  on transfer_plan_targets (user_id);
create index save_revisions_user_id_idx         on save_revisions (user_id);
create index active_saves_save_id_idx           on active_saves (save_id);
create index snapshots_user_id_idx              on snapshots (user_id);

-- ---------------------------------------------------------------------------
-- The version trigger, on every table that carries version.

do $$
declare
  t text;
begin
  foreach t in array array[
    'saves', 'clubs', 'seasons', 'players', 'formations', 'formation_positions',
    'depth_slots', 'transfer_plans', 'transfer_plan_sales', 'transfer_plan_targets'
  ] loop
    execute format(
      'create trigger set_row_version before insert or update on %I
         for each row execute function set_row_version()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Row-level security and grants (ADR 0016 §5).

do $$
declare
  t text;
begin
  -- The user tables: exactly the owner policy, and the four DML grants.
  foreach t in array array[
    'saves', 'clubs', 'seasons', 'players', 'player_positions', 'formations',
    'formation_positions', 'depth_slots', 'transfer_plans', 'transfer_plan_sales',
    'transfer_plan_targets', 'applied_batches', 'save_revisions', 'active_saves',
    'snapshots'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy owner on %I for all to app
         using (user_id = app_user_id())
         with check (user_id = app_user_id())', t);
    execute format('grant select, insert, update, delete on %I to app', t);
  end loop;

  -- The catalogue: select only. The policy adds nothing beyond the grant; it
  -- exists so every table has RLS forced and a policy, with no exceptions list.
  foreach t in array array[
    'position_groups', 'slot_codes', 'in_possession_roles',
    'out_of_possession_roles', 'playing_time_categories', 'countries'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy catalogue_read on %I for select to app using (true)', t);
    execute format('grant select on %I to app', t);
  end loop;
end $$;
