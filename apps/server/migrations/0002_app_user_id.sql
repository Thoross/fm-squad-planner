-- The per-transaction user for row-level security (ADR 0016 §4).
--
-- Fails closed: when app.user_id is unset, or empty after a local reset,
-- this returns NULL. Every USING predicate then matches no rows and every
-- WITH CHECK fails.
create function app_user_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

revoke execute on function app_user_id() from public;
grant execute on function app_user_id() to app;
