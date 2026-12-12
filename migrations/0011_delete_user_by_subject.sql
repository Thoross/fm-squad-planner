-- delete_user_by_subject: an account whose identity Kinde has already deleted
-- (ADR 0014 step 4, ADR 0016 §2, ADR 0018 §8). The webhook calls it after it
-- verifies Kinde's event, and the sweep for a subject Kinde no longer has.
--
-- It deletes the users row, so the cascade empties every user table, and the
-- account's rate counter rows, which have no foreign key (ADR 0023 §9).
--
-- It writes the outbox row too: an access token outlives its identity by up to
-- 15 minutes, and without the row resolve_user would create the account again
-- (ADR 0018 §4). Kinde's delete is already done, so identity_deleted_at is set
-- and the sweep only has to purge the row. This happens with no users row too:
-- the account may have deleted itself and still await Kinde's confirmation, or
-- its first call may be yet to come. A repeat keeps the time already set.
create function delete_user_by_subject(p_subject text) returns void
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  delete from public.users u where u.subject = p_subject returning u.id into v_id;
  delete from public.rate_counters r where r.scope_key = v_id::text;

  insert into public.pending_identity_deletions as d (subject, requested_at, identity_deleted_at)
    values (p_subject, now(), now())
    on conflict (subject) do update
      set identity_deleted_at = coalesce(d.identity_deleted_at, excluded.identity_deleted_at);
end
$$;

revoke execute on function delete_user_by_subject(text) from public;
grant execute on function delete_user_by_subject(text) to app, sweeper;
