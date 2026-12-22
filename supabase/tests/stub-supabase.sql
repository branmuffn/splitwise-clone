-- Minimal stand-in for what Supabase provides before schema.sql runs: the API roles, an auth
-- schema with auth.users and auth.uid(), and Supabase's default table grants (anon and
-- authenticated get ALL on new tables in public). Only for a throwaway plain Postgres or PGlite
-- (see run-pglite.mjs). NEVER run this against a real Supabase project.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end
$$;

create schema if not exists auth;
create table if not exists auth.users (
  id                 uuid primary key,
  email              text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  is_anonymous       boolean not null default false,
  created_at         timestamptz not null default now()
);

-- Same lookup order as Supabase's auth.uid().
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- pg_cron, reduced to what the clean-up migrations use. Like the real one: scheduling a name again replaces that job,
-- and unscheduling a name that isn't there is an error.
create schema if not exists cron;
create table if not exists cron.job (
  jobid    bigint generated always as identity primary key,
  jobname  text,
  schedule text not null,
  command  text not null,
  username text not null default current_user,
  active   boolean not null default true,
  unique (jobname, username)
);
create or replace function cron.schedule(job_name text, schedule text, command text)
returns bigint
language sql
as $$
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname, username) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid;
$$;
create or replace function cron.unschedule(job_name text)
returns boolean
language plpgsql
as $$
begin
  delete from cron.job where jobname = job_name and username = current_user;
  if not found then
    raise exception 'could not find valid entry for job "%"', job_name;
  end if;
  return true;
end;
$$;
