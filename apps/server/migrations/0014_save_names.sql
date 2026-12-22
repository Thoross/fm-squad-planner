-- A save's name and its edit time (client ADR 0031 §§3, 4). The name is
-- required, never blank and not unique. edited_at sits beside revision and is
-- set by the statement that moves it.

-- Taken in the order saving and loading take them, so neither can deadlock with
-- this: a write claims its key in applied_batches first, and a load reads the
-- revision before the save. An account delete cascades to saves first, so it can
-- still deadlock. No order suits both: whichever Postgres cancels rolls back
-- whole and is safe to run again.
lock table applied_batches, save_revisions, saves in access exclusive mode;

-- The name backfills from the manager's. set_row_version() is off for that
-- update: moving every save's version would put open clients in conflict. The
-- blank default lasts only until the backfill, and the check then fails the
-- whole migration if any row was missed.
alter table saves add column name text not null default '';
alter table saves disable trigger set_row_version;
update saves set name = manager_name;
alter table saves enable trigger set_row_version;
alter table saves
  alter column name drop default,
  add check (length(btrim(name)) > 0);

-- The API revision running while this applies, or one rolled back to, inserts
-- no name (ADR 0024 §3). A contract migration drops this in a later release.
create function name_save_after_manager() returns trigger
language plpgsql as $$
begin
  new.name := new.manager_name;
  return new;
end $$;

revoke execute on function name_save_after_manager() from public;

create trigger name_save_after_manager before insert on saves
  for each row when (new.name is null) execute function name_save_after_manager();

alter table save_revisions add column edited_at timestamptz not null default now();

-- The newest time any row of the save was written. player_positions has none.
with touched (save_id, updated_at) as (
  select id, updated_at from saves
  union all select save_id, updated_at from clubs
  union all select c.save_id, t.updated_at from seasons t join clubs c on c.id = t.club_id
  union all select c.save_id, t.updated_at from players t join clubs c on c.id = t.club_id
  union all select c.save_id, t.updated_at from formations t join clubs c on c.id = t.club_id
  union all
    select c.save_id, t.updated_at from formation_positions t join clubs c on c.id = t.club_id
  union all select c.save_id, t.updated_at from depth_slots t join clubs c on c.id = t.club_id
  union all select c.save_id, t.updated_at from transfer_plans t join clubs c on c.id = t.club_id
  union all
    select c.save_id, t.updated_at from transfer_plan_sales t join clubs c on c.id = t.club_id
  union all
    select c.save_id, t.updated_at from transfer_plan_targets t join clubs c on c.id = t.club_id
)
update save_revisions r
   set edited_at = newest.updated_at
  from (select save_id, max(updated_at) as updated_at from touched group by save_id) newest
 where newest.save_id = r.save_id;
