-- The sweep's enumeration and outbox helpers (ADR 0016 §2, ADR 0018 §4,
-- server v1 ticket 17). Granted to sweeper only: app can neither list
-- subjects nor touch the outbox past its own deletion.

-- Every local subject, so the sweep can find the ones Kinde no longer has.
create function list_subjects() returns setof text
  language sql
  stable
  security definer
  set search_path = pg_catalog, public
as $$
  select u.subject from public.users u;
$$;

-- Outbox rows whose Kinde delete is not yet confirmed: the sweep retries them.
create function list_unconfirmed_identity_deletions() returns setof text
  language sql
  stable
  security definer
  set search_path = pg_catalog, public
as $$
  select d.subject from public.pending_identity_deletions d
   where d.identity_deleted_at is null;
$$;

-- Kinde confirmed a retried delete. Like record_identity_deleted, it sets
-- only a null time, so the purge clock never moves, and creates no row.
create function confirm_identity_deletion(p_subject text) returns void
  language sql
  security definer
  set search_path = pg_catalog, public
as $$
  update public.pending_identity_deletions d
     set identity_deleted_at = now()
   where d.subject = p_subject
     and d.identity_deleted_at is null;
$$;

-- Removes the rows Kinde confirmed longer ago than p_older_than, and answers
-- how many. The sweep passes the access-token lifetime plus skew, from the
-- same config value the token check uses, so no token can outlive its row.
-- A null interval removes nothing.
create function purge_identity_deletions(p_older_than interval) returns integer
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  delete from public.pending_identity_deletions d
   where d.identity_deleted_at < now() - p_older_than;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

revoke execute on function list_subjects() from public;
revoke execute on function list_unconfirmed_identity_deletions() from public;
revoke execute on function confirm_identity_deletion(text) from public;
revoke execute on function purge_identity_deletions(interval) from public;
grant execute on function list_subjects() to sweeper;
grant execute on function list_unconfirmed_identity_deletions() to sweeper;
grant execute on function confirm_identity_deletion(text) to sweeper;
grant execute on function purge_identity_deletions(interval) to sweeper;
