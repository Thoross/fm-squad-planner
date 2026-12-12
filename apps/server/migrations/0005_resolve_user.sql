-- resolve_user: a verified token's subject to the mirror's users.id
-- (ADR 0014 steps 2 and 3, ADR 0016 §2 and §4).
--
-- The API calls it in its own short transaction after the bearer check and
-- before withUser. It is the only way a users row is created. It returns NULL,
-- which the API answers with 401, for a subject in the deletion outbox, so a
-- token issued before an account deletion cannot bring the account back.
--
-- The outbox is checked after the insert, not before. Under read committed, an
-- account deletion can commit (row deleted, outbox row written) while the
-- insert waits on the row's lock; the insert then succeeds, and only a later
-- statement sees the outbox row. That row is the one this call made, so it is
-- removed again here. A row that already existed is left for the deletion
-- functions and the sweep.
--
-- ADR 0023's new-account limits join the insert branch with ticket 13.
create function resolve_user(p_subject text) returns uuid
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
declare
  v_id       uuid;
  v_inserted boolean := false;
begin
  if p_subject is null or p_subject = '' then
    return null;
  end if;

  insert into public.users (subject) values (p_subject)
    on conflict (subject) do nothing
    returning id into v_id;
  v_inserted := v_id is not null;

  if exists (select 1 from public.pending_identity_deletions where subject = p_subject) then
    if v_inserted then
      delete from public.users where id = v_id;
    end if;
    return null;
  end if;

  if not v_inserted then
    select id into v_id from public.users where subject = p_subject;
  end if;
  return v_id;
end
$$;

revoke execute on function resolve_user(text) from public;
grant execute on function resolve_user(text) to app;
