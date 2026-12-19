-- A stand-in for pg_net on the scratch database only (supabase/scratch/README.md): net.http_post records the
-- request and sends nothing.
create schema if not exists net;
create table net.requests_made (
  id bigserial primary key,
  url text,
  body jsonb,
  headers jsonb,
  made_at timestamptz not null default now()
);
create function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
  timeout_milliseconds integer default 5000
) returns bigint language sql
as $$ insert into net.requests_made (url, body, headers) values (url, body, headers) returning id $$;
grant usage on schema net to postgres;
grant all on all tables in schema net to postgres;
grant all on all sequences in schema net to postgres;
grant execute on all functions in schema net to postgres;
