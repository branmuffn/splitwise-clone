-- Longer invite codes, and repeating expenses in the group creator's time zone (Brian runs this once, by hand)
--
-- HOW TO RUN: Supabase -> SQL Editor -> New query -> paste this whole file -> Run. Put the new version of the website live
-- first (the old one refuses the longer codes). Safe to run more than once. It runs as one step: if anything fails, nothing
-- changes. It changes no group, expense, payment or existing invite code.
--
-- WHAT IT DOES
-- 1. New invite codes have 10 characters instead of 6, so nobody can guess one. Codes and links people already have keep
--    working; "New invite code" in a group's Settings makes a long one.
-- 2. A repeating expense is added when the day starts where the group's creator is, not at midnight UTC. The app saves the
--    creator's time zone when they open the group; until then nothing changes (UTC).
--
-- The same functions are in supabase/schema.sql. Tests: supabase/tests/review-fixes.mjs.
-- Don't run 20261222100000_review_fixes.sql again after this one: repeats would go back to UTC (then run this one again).

alter table public.groups add column if not exists time_zone text;
alter table public.groups drop constraint if exists groups_join_code_check;
alter table public.groups add constraint groups_join_code_check check (join_code ~ '^([A-Z0-9]{6}|[A-Z0-9]{10})$');

create or replace function public.new_join_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 letters and digits, no 0/O/1/I
  code text;
  b bytea;
  i integer;
begin
  -- 10 characters since 2026-12-22 (Brian): an invite never expires, so it must be too long to guess. Older 6-character
  -- codes keep working until someone makes a new one. The randomness is gen_random_uuid's (made for secrets, unlike
  -- random()); bytes 6 and 8 of a uuid are partly fixed, so only the last six and the first four are used.
  loop
    b := uuid_send(gen_random_uuid());
    code := '';
    foreach i in array array[0, 1, 2, 3, 10, 11, 12, 13, 14, 15] loop
      code := code || substr(alphabet, 1 + (get_byte(b, i) & 31), 1);
    end loop;
    exit when not exists (select 1 from public.groups where join_code = code);
  end loop;
  return code;
end;
$$;

-- "Today" for a group: in its creator's time zone (Brian, 2026-12-22), or UTC until the creator has opened the group once.
create or replace function public.group_today(gid uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone coalesce((select g.time_zone from public.groups g where g.id = gid), 'UTC'))::date;
$$;

-- The app tells it the creator's time zone when they open the group. Anyone else, and any unknown name, changes nothing.
create or replace function public.set_group_time_zone(gid uuid, tz text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(gid) or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = tz) then
    return false;
  end if;
  update public.groups set time_zone = tz where id = gid and created_by = auth.uid() and time_zone is distinct from tz;
  return exists (select 1 from public.groups where id = gid and created_by = auth.uid());
end;
$$;

-- Same as before, with the group's own "today".
create or replace function public.reset_repeat_count()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  step interval;
begin
  if new.repeat_interval is distinct from old.repeat_interval
     or new.expense_date is distinct from old.expense_date then
    if new.repeat_interval = 'none' then
      new.repeat_anchor := null;
      return new;
    end if;
    new.repeat_anchor := new.expense_date;
    new.repeat_count := 0;
    if old.repeat_count > 0 or exists (select 1 from public.expenses c where c.recurring_source_id = new.id) then
      step := case new.repeat_interval
        when 'weekly' then interval '1 week'
        when 'biweekly' then interval '2 weeks'
        when 'monthly' then interval '1 month'
        else interval '1 year' end;
      while (new.repeat_anchor + step * (new.repeat_count + 1))::date <= public.group_today(new.group_id) loop
        new.repeat_count := new.repeat_count + 1;
      end loop;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.materialize_recurring(gid uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  step interval;
  next_date date;
  made integer := 0;
  new_id uuid;
begin
  if not public.is_group_member(gid) then
    return 0;
  end if;

  for t in
    select * from public.expenses
    where group_id = gid and repeat_interval <> 'none' and repeat_anchor is not null
    for update
  loop
    -- The payer or someone in the split left the group: no more copies (they could never be paid back). 2026-12-22.
    continue when not public.is_user_in_group(gid, t.paid_by)
      or exists (select 1 from public.expense_splits s where s.expense_id = t.id and not public.is_user_in_group(gid, s.user_id));
    step := case t.repeat_interval
      when 'weekly' then interval '1 week'
      when 'biweekly' then interval '2 weeks'
      when 'monthly' then interval '1 month'
      else interval '1 year' end;
    loop
      -- Always count from the anchor so month-end dates don't drift (Jan 31 -> Feb 28 -> Mar 31).
      next_date := (t.repeat_anchor + step * (t.repeat_count + 1))::date;
      exit when next_date > public.group_today(gid) or made >= 200;

      insert into public.expenses
        (group_id, description, amount_cents, currency, paid_by, category, notes, expense_date,
         split_type, split_details, created_by, recurring_source_id)
      values
        (t.group_id, t.description, t.amount_cents, t.currency, t.paid_by, t.category, t.notes, next_date,
         t.split_type, t.split_details, t.created_by, t.id)
      returning id into new_id;

      insert into public.expense_splits (expense_id, group_id, user_id, share_cents)
      select new_id, t.group_id, user_id, share_cents
      from public.expense_splits where expense_id = t.id;

      t.repeat_count := t.repeat_count + 1;
      update public.expenses set repeat_count = t.repeat_count where id = t.id;
      made := made + 1;
    end loop;
  end loop;
  return made;
end;
$$;

revoke execute on function public.new_join_code()                      from public, anon, authenticated;
revoke execute on function public.reset_repeat_count()                 from public, anon, authenticated;
revoke execute on function public.materialize_recurring(uuid)          from public, anon;
grant  execute on function public.materialize_recurring(uuid)          to authenticated;
revoke execute on function public.group_today(uuid)                    from public, anon;
revoke execute on function public.set_group_time_zone(uuid, text)      from public, anon;
grant  execute on function public.group_today(uuid)                    to authenticated;
grant  execute on function public.set_group_time_zone(uuid, text)      to authenticated;

-- What you should see: one row, 10 | true
select char_length(public.new_join_code()) as new_code_length,
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'groups' and column_name = 'time_zone') as time_zone_ready;
