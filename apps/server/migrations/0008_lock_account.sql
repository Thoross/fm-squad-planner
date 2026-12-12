-- lock_account: one account's writes, serialised (ADR 0022 §5, as widened by
-- ADR 0023 §4; ADR 0016 §2).
--
-- The storage cap reads and then decides: two concurrent writes could each see
-- 2 saves, or each see 9.5 MiB, and both commit. createSave and every batch
-- call this first in their transaction, so the second waits until the first
-- commits and then measures what it left.
--
-- A function because the app role has no grants on users (ADR 0016 §5). It
-- exposes a lock, not a read, and returns nothing. With no user set,
-- app_user_id() is NULL and it locks nothing.
create function lock_account() returns void
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
begin
  perform 1 from public.users where id = public.app_user_id() for update;
end
$$;

revoke execute on function lock_account() from public;
grant execute on function lock_account() to app;
