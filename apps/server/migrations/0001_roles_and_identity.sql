-- Runtime roles and the identity mirror (ADR 0014, ADR 0016 §1 and §5).
--
-- Created with plain CREATE ROLE, so they start without neon_superuser,
-- BYPASSRLS or ownership of anything. Passwords are set from CI with
-- ALTER ROLE and never written in a migration.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app') then
    create role app login nosuperuser nobypassrls noinherit nocreatedb nocreaterole;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'sweeper') then
    create role sweeper login nosuperuser nobypassrls noinherit nocreatedb nocreaterole;
  end if;
end $$;

-- The identity mirror: RLS forced, no policies, no grants. Reachable only
-- through the named functions in ADR 0016 §2, which later tickets add.
create table users (
  id      uuid primary key default gen_random_uuid(),
  subject text not null unique
);

create table pending_identity_deletions (
  subject             text primary key,
  requested_at        timestamptz not null,
  identity_deleted_at timestamptz
);

alter table users enable row level security;
alter table users force row level security;
alter table pending_identity_deletions enable row level security;
alter table pending_identity_deletions force row level security;

revoke all on users, pending_identity_deletions from public, app, sweeper;
