-- Rate counters (ADR 0023 §9, §2; ADR 0016 §2 and §5 as amended).
--
-- One row per counter per fixed window. The scope key is a users.id, an IP as
-- 'ip:<address>', or 'global'. Byte budgets use the same table, with bytes as
-- the count. IP and global rows have no owner, so the table takes the identity
-- shape: RLS forced, no policies, no grants. It is reached only through the
-- definer functions below.
create table rate_counters (
  scope_key    text        not null,
  limit_name   text        not null,
  window_start timestamptz not null,
  count        bigint      not null,
  primary key (scope_key, limit_name, window_start)
);

-- The lazy purge finds old windows by start.
create index rate_counters_window_start on rate_counters (window_start);

alter table rate_counters enable row level security;
alter table rate_counters force row level security;
revoke all on rate_counters from public, app, sweeper;

-- Removes every window that started more than a day ago, so every window has
-- ended (the longest is a UTC day). It runs in each counting call rather than
-- on a schedule. It is measured against the database's clock, not the
-- caller's: a caller's `p_at` places its own counters, and must not be able to
-- purge everyone else's.
create function purge_rate_counters() returns void
  language sql
  security definer
  set search_path = pg_catalog, public
as $$
  -- SKIP LOCKED: a row another call is already deleting is left to it, so
  -- requests just after a day rolls do not queue behind the first purger.
  delete from public.rate_counters r
   where (r.scope_key, r.limit_name, r.window_start) in (
     select o.scope_key, o.limit_name, o.window_start
       from public.rate_counters o
      where o.window_start < now() - interval '1 day'
        for update skip locked
   );
$$;

revoke execute on function purge_rate_counters() from public;

-- hit_limits: adds each amount to its counter in the window holding `p_at`,
-- and answers each counter's total and the seconds until its window rolls,
-- in the order given. The caller compares the totals with its figures (ADR
-- 0023 §10 keeps every figure in the app). An amount of 0 reads a counter
-- without writing one.
--
-- Arrays rather than one call per counter, so a request's limits cost one
-- statement in a transaction that already exists (ADR 0023 §8).
create function hit_limits(
  p_scope_keys  text[],
  p_limit_names text[],
  p_windows     text[],
  p_amounts     bigint[],
  p_at          timestamptz
) returns table (total bigint, retry_after integer)
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
declare
  v_n     integer := coalesce(cardinality(p_scope_keys), 0);
  v_start timestamptz;
  v_count bigint;
begin
  if p_at is null
     or coalesce(cardinality(p_limit_names), 0) <> v_n
     or coalesce(cardinality(p_windows), 0) <> v_n
     or coalesce(cardinality(p_amounts), 0) <> v_n then
    raise exception 'hit_limits: mismatched arguments';
  end if;

  perform public.purge_rate_counters();

  for i in 1 .. v_n loop
    if p_windows[i] is null or p_windows[i] not in ('minute', 'hour', 'day') then
      raise exception 'hit_limits: unknown window %', p_windows[i];
    end if;
    if p_amounts[i] is null or p_amounts[i] < 0 then
      raise exception 'hit_limits: amount must not be negative';
    end if;
    v_start := date_trunc(p_windows[i], p_at, 'UTC');

    if p_amounts[i] = 0 then
      select coalesce(max(r.count), 0) into v_count
        from public.rate_counters r
       where r.scope_key = p_scope_keys[i]
         and r.limit_name = p_limit_names[i]
         and r.window_start = v_start;
    else
      insert into public.rate_counters as r (scope_key, limit_name, window_start, count)
        values (p_scope_keys[i], p_limit_names[i], v_start, p_amounts[i])
        on conflict (scope_key, limit_name, window_start)
          do update set count = r.count + excluded.count
        returning r.count into v_count;
    end if;

    total := v_count;
    retry_after := greatest(
      1,
      ceil(extract(epoch from (v_start + ('1 ' || p_windows[i])::interval) - p_at))
    )::integer;
    return next;
  end loop;
end
$$;

revoke execute on function hit_limits(text[], text[], text[], bigint[], timestamptz) from public;
grant execute on function hit_limits(text[], text[], text[], bigint[], timestamptz) to app;

-- add_read_bytes: a save-sized read's response bytes, added after the read to
-- the caller's and the global daily budget (ADR 0023 §5). The caller is
-- app_user_id(), so a user transaction can only charge its own account. With
-- no user set it adds nothing. Answers the global total, for the 80% signal.
create function add_read_bytes(p_limit_name text, p_bytes bigint, p_at timestamptz)
  returns bigint
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
declare
  v_user   uuid := public.app_user_id();
  v_global bigint;
begin
  if v_user is null then
    return null;
  end if;
  select h.total into v_global
    from public.hit_limits(
      array[v_user::text, 'global'],
      array[p_limit_name, p_limit_name],
      array['day', 'day'],
      array[p_bytes, p_bytes],
      p_at
    ) with ordinality as h(total, retry_after, n)
   where h.n = 2;
  return v_global;
end
$$;

revoke execute on function add_read_bytes(text, bigint, timestamptz) from public;
grant execute on function add_read_bytes(text, bigint, timestamptz) to app;

-- resolve_user with ADR 0023 §2's new-account limits on its insert branch.
--
-- It is an overload, so the revision running while this applies keeps calling
-- resolve_user(text) (ADR 0024 §3). A contract migration drops that one once
-- no running revision calls it.
--
-- `p_ip_key` is the counter's scope key for the caller's IP, built by the app
-- (src/db/rate-counters.ts), so the key has one definition.
--
-- A returning user pays nothing. A first call is counted per IP and, only if
-- the IP is under its limit, globally, so one refused IP cannot spend the
-- global day. Over either, the row this call inserted is deleted again before
-- the transaction ends, so no account is created, and the answer names the
-- limit. `new_accounts` is the global day's total when it was counted.
create function resolve_user(
  p_subject     text,
  p_ip_key      text,
  p_at          timestamptz,
  p_ip_limit    text,
  p_ip_max      bigint,
  p_global_limit text,
  p_global_max  bigint
) returns table (id uuid, refused_scope text, retry_after integer, new_accounts bigint)
  language plpgsql
  security definer
  set search_path = pg_catalog, public
as $$
declare
  v_id       uuid;
  v_inserted boolean := false;
  v_total    bigint;
  v_retry    integer;
begin
  if p_subject is null or p_subject = '' then
    return next;
    return;
  end if;

  insert into public.users (subject) values (p_subject)
    on conflict (subject) do nothing
    returning users.id into v_id;
  v_inserted := v_id is not null;

  -- As in resolve_user(text): the outbox is checked after the insert.
  if exists (select 1 from public.pending_identity_deletions d where d.subject = p_subject) then
    if v_inserted then
      delete from public.users u where u.id = v_id;
    end if;
    return next;
    return;
  end if;

  if not v_inserted then
    select u.id into id from public.users u where u.subject = p_subject;
    return next;
    return;
  end if;

  select h.total, h.retry_after into v_total, v_retry
    from public.hit_limits(
      array[p_ip_key],
      array[p_ip_limit], array['day'], array[1::bigint], p_at
    ) h;
  if v_total > p_ip_max then
    delete from public.users u where u.id = v_id;
    refused_scope := 'ip';
    retry_after := v_retry;
    return next;
    return;
  end if;

  select h.total, h.retry_after into v_total, v_retry
    from public.hit_limits(
      array['global'], array[p_global_limit], array['day'], array[1::bigint], p_at
    ) h;
  new_accounts := v_total;
  if v_total > p_global_max then
    delete from public.users u where u.id = v_id;
    refused_scope := 'global';
    retry_after := v_retry;
    return next;
    return;
  end if;

  id := v_id;
  return next;
end
$$;

revoke execute on function resolve_user(text, text, timestamptz, text, bigint, text, bigint) from public;
grant execute on function resolve_user(text, text, timestamptz, text, bigint, text, bigint) to app;
