-- The scratch database's stand-ins for what Supabase provides before any of our migrations runs
-- (first chat, 11 December 2026; supabase/scratch/README.md). Run once, as the superuser, on an empty
-- database, before the migrations in supabase/migrations/ in file order. Never run on the live project.
--
-- Each stand-in is the smallest thing our migrations and supabase/tests/ use, and no more:
-- - the roles anon, authenticated, service_role and supabase_auth_admin, with the grants Supabase gives on public;
-- - auth.users with the columns we read and write, and auth.uid() as Supabase defines it;
-- - the schema extensions, with pgcrypto in it;
-- - vault: secrets kept as plain text (Supabase encrypts them); create_secret, update_secret, decrypted_secrets.
-- pg_net and pg_cron are stood in by two small extensions in supabase/scratch/extensions/: they record a
-- schedule or a request and never run or send anything.

-- Roles belong to the server, not the database, so a second build on the same server finds them made.
-- On Supabase they are NOLOGIN roles that the API switches to; service_role bypasses row security.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if; end $$;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if; end $$;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if; end $$;
-- postgres: on Supabase the role our migrations run as is not a superuser. It may create roles and
-- databases, bypasses row security, and is a member of the API roles, so a test can SET ROLE to them.
-- The scratch server's superuser is another role (supabase_admin, as on Supabase), and run.sh applies the
-- migrations and runs the tests as postgres, so a migration that needs a superuser fails here too.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'postgres') then
  create role postgres login createrole createdb bypassrls inherit; end if; end $$;
grant anon, authenticated, service_role to postgres;

-- The role Supabase's own sign-in service works as; our baseline lets it reach app_private for the sign-up trigger.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin noinherit; end if; end $$;

-- Supabase's grants on the public schema: usage, and all on what is created there later (our migrations
-- then revoke what they mean to). Without them the migrations' revokes would prove nothing.
grant usage on schema public to anon, authenticated, service_role;
grant all on schema public to postgres;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;

-- extensions, as on Supabase.
create schema extensions;
grant usage on schema extensions to postgres, anon, authenticated, service_role;
create extension pgcrypto with schema extensions;

-- auth: the users table with the columns our migrations and tests use, and auth.uid().
create schema auth;
grant usage on schema auth to postgres, anon, authenticated, service_role;
create table auth.users (
  instance_id uuid,
  id uuid primary key,
  aud varchar(255),
  role varchar(255),
  email varchar(255),
  encrypted_password varchar(255),
  email_confirmed_at timestamptz,
  invited_at timestamptz,
  last_sign_in_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  is_anonymous boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
-- As Supabase defines it: the request's subject, from the older single setting or from the claims.
create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant execute on function auth.uid() to postgres, anon, authenticated, service_role;
-- On Supabase postgres holds every right on auth.users (owned by supabase_auth_admin), so our migrations add
-- triggers to it and the tests add made-up people to it.
alter schema auth owner to supabase_auth_admin;
alter table auth.users owner to supabase_auth_admin;
grant all on auth.users to postgres;

-- vault: plain text here; the real one encrypts. Only the shape our migrations use.
create schema vault;
create table vault.secrets (
  id uuid primary key default gen_random_uuid(),
  name text unique,
  description text not null default '',
  secret text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create view vault.decrypted_secrets as
  select id, name, description, secret, secret as decrypted_secret, created_at, updated_at from vault.secrets;
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null)
returns uuid language sql
as $$ insert into vault.secrets (secret, name, description) values (new_secret, new_name, coalesce(new_description, '')) returning id $$;
create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null, new_key_id uuid default null)
returns void language sql
as $$
  update vault.secrets set
    secret = coalesce(new_secret, secret),
    name = coalesce(new_name, name),
    description = coalesce(new_description, description),
    updated_at = now()
  where id = secret_id
$$;
-- On Supabase no API role can read vault; only security definer functions owned by postgres do.
revoke all on schema vault from public;
grant usage on schema vault to postgres;
grant all on vault.secrets, vault.decrypted_secrets to postgres;
grant execute on function vault.create_secret(text, text, text, uuid), vault.update_secret(uuid, text, text, text, uuid) to postgres;
