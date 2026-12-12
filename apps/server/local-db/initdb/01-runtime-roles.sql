-- Runs once, when the local Postgres first starts. Migration 0001 creates the
-- runtime roles with no password, and CI then sets one with ALTER ROLE. Here
-- the roles exist before the migrations run, with local passwords, so 0001's
-- `if not exists` skips them. The attributes must stay identical to 0001's.
-- Roles belong to the cluster, so both databases share them.
create role app login nosuperuser nobypassrls noinherit nocreatedb nocreaterole
  password 'app-test-password';
create role sweeper login nosuperuser nobypassrls noinherit nocreatedb nocreaterole
  password 'sweeper-test-password';

-- The development database. `fmsp`, the specs' database, is the image's
-- POSTGRES_DB.
create database fmsp_dev;
