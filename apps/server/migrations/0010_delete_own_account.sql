-- delete_own_account: the caller's account, deleted in fact (ADR 0018 §3,
-- ADR 0016 §2).
--
-- It deletes the users row named by app_user_id(), so the foreign keys'
-- cascade empties every user table, snapshots included. It deletes the
-- account's rate counter rows, which are keyed by the users.id and have no
-- foreign key (ADR 0023 §9). It writes the outbox row, so resolve_user answers
-- 401 for the subject from the moment this commits (ADR 0018 §4).
--
-- It takes no argument, so it cannot be pointed at another user. With no
-- user set, or for an account already deleted, it does nothing and returns
-- null. Otherwise it returns the subject, which the API needs for Kinde's
-- delete after the commit. The API never logs it.
--
-- An outbox row that already exists is kept with its requested_at: the
-- deletion it records happened first.
create function delete_own_account() returns text
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
declare
  v_id      uuid := public.app_user_id();
  v_subject text;
begin
  if v_id is null then
    return null;
  end if;

  delete from public.users u where u.id = v_id returning u.subject into v_subject;
  if v_subject is null then
    return null;
  end if;

  delete from public.rate_counters r where r.scope_key = v_id::text;

  insert into public.pending_identity_deletions (subject, requested_at)
    values (v_subject, now())
    on conflict (subject) do nothing;

  return v_subject;
end
$$;

revoke execute on function delete_own_account() from public;
grant execute on function delete_own_account() to app;

-- record_identity_deleted: Kinde confirmed the identity's delete (ADR 0018
-- §3 step 2). It sets identity_deleted_at on an outbox row that has none, and
-- touches nothing else: no row is created, and a time already set is kept, so
-- the sweep's 17-minute purge clock (ADR 0018 §4) never moves.
--
-- The API calls it right after the in-request Kinde delete, when the caller's
-- users row is already gone, so it takes the subject. The sweep's own outbox
-- helpers arrive with ticket 17, under sweeper's grants.
create function record_identity_deleted(p_subject text) returns void
  language sql
  security definer
  set search_path = pg_catalog, public
as $$
  update public.pending_identity_deletions d
     set identity_deleted_at = now()
   where d.subject = p_subject
     and d.identity_deleted_at is null;
$$;

revoke execute on function record_identity_deleted(text) from public;
grant execute on function record_identity_deleted(text) to app;
