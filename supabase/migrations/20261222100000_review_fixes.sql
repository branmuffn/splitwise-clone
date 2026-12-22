-- Fixes from the review of 2026-12-21 (Brian runs this once, by hand)
--
-- HOW TO RUN: Supabase -> SQL Editor -> New query -> paste this whole file -> Run. It works with the website as it is now
-- and with the new version, so it doesn't matter which goes first. Safe to run more than once. It runs as one step: if
-- anything fails, nothing changes. It doesn't delete or change any group, expense or payment itself.
--
-- WHAT IT DOES
-- 1. The nightly clean-up stops deleting real people's money history. It used to delete accounts that were in no group any
--    more, and with them the groups, expenses, shares and payments they had in groups they left.
--      STILL DELETED: demo accounts after 30 days and test accounts after 1 day, with their own groups, but only when
--        nobody else ever appeared in any of those groups. The people added by name in those groups go with them. Also
--        accounts nobody used: in no group, with nothing ever logged (added by name and removed again: after 1 day;
--        name-only "Start now" accounts: after 30 days).
--      NEVER DELETED: an account with an email of its own; a name-only account or a person added by name that made a group
--        or has an expense, share, payment or comment; any group a real person is in or was ever in, and the demo or test
--        accounts in it. When it isn't clear who someone was, everything stays.
--    The job is replaced first and then switched on (every day, 4am UTC, same name as before). That works whether the job
--    is still there or you switched it off with: select cron.unschedule('cleanup-demo-accounts');
-- 2. The same new expense sent twice (bad signal, two open windows) is stored once. An edit based on an older version is
--    refused, so the app can show both versions.
-- 3. Repeating expenses: "Stop repeating" and then repeating again, or changing the date, no longer adds the past copies a
--    second time. No more copies for someone who left; those expenses stop when a person leaves or is removed. "Stop
--    repeating" works even when the payer already left.
-- 4. Removing someone makes a new invite code, so their old link stops working. The app can say who left by name.
-- 5. "That's me": an expense both of you were on becomes "By amount", so a later edit keeps the right shares.
--
-- The same functions are in supabase/schema.sql (the clean-up is only here). Tests: supabase/tests/review-fixes.mjs.
-- Don't run the older clean-up files again after this one: they would bring the old clean-up back.

-- ------------------------------------------------------------
-- 1. The nightly clean-up
-- ------------------------------------------------------------

-- What a run would remove right now: one row per group and per account. Reads only. (supabase/cleanup_preview.sql has the
-- same rules as a query that also works before this file was run.)
create or replace function public.cleanup_plan()
returns table (kind text, id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive
  -- Everyone who appears in a group, now or ever: made it, is in it, or is in its expenses, shares, payments, comments or
  -- activity list. A person the list can't name is an empty id.
  people as (
    select g.id as gid, g.created_by as uid from public.groups g
    union select m.group_id, m.user_id from public.group_members m
    union select e.group_id, e.paid_by from public.expenses e
    union select e.group_id, e.created_by from public.expenses e
    union select s.group_id, s.user_id from public.expense_splits s
    union select p.group_id, p.from_user from public.payments p
    union select p.group_id, p.to_user from public.payments p
    union select p.group_id, p.created_by from public.payments p
    union select c.group_id, c.user_id from public.expense_comments c
    union select a.group_id, a.actor_id from public.activity a
    union
    select a.group_id, case when d.value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then d.value::uuid end
    from public.activity a, lateral jsonb_each_text(a.details) d
    where d.key in ('user_id', 'from_user', 'to_user', 'left_user')
      -- A name someone added and removed again, whose unused account is already gone: not a real person.
      and not (exists (select 1 from public.activity b where b.group_id = a.group_id and b.kind = 'standin_added' and b.details ->> 'user_id' = d.value)
               and not exists (select 1 from auth.users u where u.id::text = d.value))
  ),
  -- Demo and test accounts past their age limit.
  due as (
    select u.id from auth.users u
    where (u.email like 'demo-%@example.com' and u.created_at < now() - interval '30 days')
       or (u.email like 'claude-e2e-%@example.com' and u.created_at < now() - interval '1 day')
       or (u.is_anonymous and u.created_at < now() - interval '1 day'
           and exists (select 1 from public.profiles p where p.id = u.id and p.display_name like 'E2E %'))
  ),
  -- Groups that stay: anyone else appears in them (a stand-in of that same group doesn't count as someone else), or they
  -- share a demo or test account with a group that stays (an account is removed with all its groups, or not at all).
  keep as (
    select x.gid from people x
    where x.uid is null
       or (not exists (select 1 from due where due.id = x.uid)
           and not exists (select 1 from public.profiles p where p.id = x.uid and p.standin_group = x.gid))
    union
    select other.gid
    from keep
    join people mine on mine.gid = keep.gid
    join due on due.id = mine.uid
    join people other on other.uid = mine.uid
  ),
  gone_groups as (
    select distinct x.gid from people x join due on due.id = x.uid
    where not exists (select 1 from keep where keep.gid = x.gid)
  ),
  gone_accounts as (
    -- Demo and test accounts, when every group they touch goes too.
    select due.id from due
    where not exists (select 1 from people x join keep on keep.gid = x.gid where x.uid = due.id)
    union
    -- The stand-ins of those groups.
    select p.id from public.profiles p join gone_groups on gone_groups.gid = p.standin_group
    where not exists (select 1 from people x join keep on keep.gid = x.gid where x.uid = p.id)
    union
    -- Unused accounts: in no group and nothing was ever logged for them. A removed stand-in after 1 day, a name-only
    -- account ("Start now") after 30 days.
    select u.id from auth.users u
    where u.is_anonymous
      and (u.created_at < now() - interval '30 days'
           or (u.created_at < now() - interval '1 day'
               and exists (select 1 from public.profiles p where p.id = u.id and p.standin_group is not null)))
      and not exists (select 1 from public.group_members m where m.user_id = u.id)
      and not exists (select 1 from public.groups g where g.created_by = u.id)
      and not exists (select 1 from public.expenses e where e.paid_by = u.id or e.created_by = u.id)
      and not exists (select 1 from public.expense_splits s where s.user_id = u.id)
      and not exists (select 1 from public.payments p where p.from_user = u.id or p.to_user = u.id or p.created_by = u.id)
      and not exists (select 1 from public.expense_comments c where c.user_id = u.id)
  )
  select 'group', gone_groups.gid from gone_groups
  union all
  select 'account', gone_accounts.id from gone_accounts;
$$;

create or replace function public.cleanup_old_demo_accounts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  gids uuid[];
  uids uuid[];
  removed integer;
begin
  -- Nobody can join or add anything between making the list and removing what is on it (a moment, at 4am UTC).
  lock table public.groups, public.group_members, public.expenses, public.expense_splits, public.payments,
             public.expense_comments in share row exclusive mode;
  select array_agg(p.id) filter (where p.kind = 'group'), array_agg(p.id) filter (where p.kind = 'account')
    into gids, uids from public.cleanup_plan() p;
  delete from public.groups g where g.id = any(gids);
  delete from auth.users u where u.id = any(uids);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

-- Only the scheduler (and you, in the SQL Editor) may run them; signed-in users and visitors can't.
revoke execute on function public.cleanup_plan() from public, anon, authenticated;
revoke execute on function public.cleanup_old_demo_accounts() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 2. The same new expense sent twice is stored once, and a save based on an older version is refused
-- ------------------------------------------------------------

alter table public.expenses add column if not exists client_id uuid;
create unique index if not exists expenses_client_id_idx on public.expenses (client_id);

-- 2026-12-22: p_client_id (the same new expense sent twice is stored once) and p_base (the updated_at an edit started from:
-- if someone saved since, nothing is written and the error code is ST409). Both are optional, so older app versions work.
drop function if exists public.save_expense(uuid, uuid, text, integer, text, uuid, text, text, date, text, jsonb);
drop function if exists public.save_expense(uuid, uuid, text, integer, text, uuid, text, text, date, text, jsonb, jsonb, text);
create or replace function public.save_expense(
  p_expense_id   uuid,
  p_group_id     uuid,
  p_description  text,
  p_amount_cents integer,
  p_currency     text,
  p_paid_by      uuid,
  p_category     text,
  p_notes        text,
  p_expense_date date,
  p_split_type   text,
  p_splits       jsonb,
  p_split_details   jsonb default null,
  p_repeat_interval text default 'none',
  p_client_id       uuid default null,
  p_base            timestamptz default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  eid uuid := p_expense_id;
  split_total bigint;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'Choose at least one person to split with';
  end if;

  select coalesce(sum((s ->> 'share_cents')::bigint), 0) into split_total
  from jsonb_array_elements(p_splits) s;
  if split_total <> p_amount_cents then
    raise exception 'Split shares (%) must add up to the total (%)', split_total, p_amount_cents;
  end if;

  if eid is null then
    insert into public.expenses
      (group_id, description, amount_cents, currency, paid_by, category, notes, expense_date, split_type,
       split_details, repeat_interval, repeat_anchor, repeat_count, client_id)
    values
      (p_group_id, trim(p_description), p_amount_cents, p_currency, p_paid_by,
       coalesce(p_category, 'general'), nullif(trim(p_notes), ''),
       coalesce(p_expense_date, current_date), p_split_type,
       p_split_details, coalesce(p_repeat_interval, 'none'),
       case when coalesce(p_repeat_interval, 'none') <> 'none' then coalesce(p_expense_date, current_date) end, 0,
       p_client_id)
    on conflict (client_id) do nothing
    returning id into eid;
    if eid is null then
      -- Sent before and saved then (the answer got lost, or two open windows sent it): give back that one.
      select id into eid from public.expenses where client_id = p_client_id;
      if eid is null then
        raise exception 'This expense was already saved';
      end if;
      return eid;
    end if;
  else
    -- repeat_count is reset by the reset_repeat_count trigger when the schedule or date changes.
    update public.expenses set
      description  = trim(p_description),
      amount_cents = p_amount_cents,
      currency     = p_currency,
      paid_by      = p_paid_by,
      category     = coalesce(p_category, 'general'),
      notes        = nullif(trim(p_notes), ''),
      expense_date = coalesce(p_expense_date, current_date),
      split_type   = p_split_type,
      split_details = p_split_details,
      -- Changing the schedule (or the date) restarts it from this expense's date.
      repeat_anchor = case
        when coalesce(p_repeat_interval, 'none') = 'none' then null
        when repeat_interval is distinct from p_repeat_interval or expense_date is distinct from p_expense_date
          then coalesce(p_expense_date, current_date)
        else repeat_anchor end,
      repeat_interval = coalesce(p_repeat_interval, 'none'),
      updated_at   = now()
    where id = eid and group_id = p_group_id and (p_base is null or updated_at = p_base);
    if not found then
      if p_base is not null and exists (select 1 from public.expenses where id = eid and group_id = p_group_id) then
        raise exception 'Someone changed this expense since you opened it' using errcode = 'ST409';
      end if;
      raise exception 'Expense not found';
    end if;
    delete from public.expense_splits where expense_id = eid;
  end if;

  insert into public.expense_splits (expense_id, group_id, user_id, share_cents)
  select eid, p_group_id, (s ->> 'user_id')::uuid, (s ->> 'share_cents')::integer
  from jsonb_array_elements(p_splits) s;

  return eid;
end;
$$;


revoke execute on function public.save_expense(uuid, uuid, text, integer, text, uuid, text, text, date, text, jsonb, jsonb, text, uuid, timestamptz) from public, anon;
grant  execute on function public.save_expense(uuid, uuid, text, integer, text, uuid, text, text, date, text, jsonb, jsonb, text, uuid, timestamptz) to authenticated;

-- ------------------------------------------------------------
-- 3. Repeating expenses: never charged twice, never charged to someone who left
-- ------------------------------------------------------------

-- Restart the recurring counter when the schedule or date changes. This lives in a trigger, not in
-- save_expense, so signed-in users never need UPDATE on repeat_count (see the column grants below).
-- BEFORE triggers can change NEW without the caller holding UPDATE on those columns.
-- 2026-12-22: an expense that already made copies goes on from today instead of filling in the past a second time. The
-- dates still count from its own date (Jan 31 -> Feb 28 -> Mar 31), so the counter just skips the ones up to today.
-- Stopping keeps the counter: above 0 it remembers that copies were made, even if they were deleted since.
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
      while (new.repeat_anchor + step * (new.repeat_count + 1))::date <= current_date loop
        new.repeat_count := new.repeat_count + 1;
      end loop;
    end if;
  end if;
  return new;
end;
$$;

-- Create any recurring copies that have come due (up to today) for a group.
-- Called whenever a member opens the group or dashboard, so no cron job or secret key is needed.
-- Row locks on the templates stop two simultaneous visitors from creating duplicates.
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
      exit when next_date > current_date or made >= 200;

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

-- Someone is leaving: repeating expenses they paid for or share stop, so nobody is charged after they left (2026-12-22).
-- Each one gets an activity entry that says why (left_user). Only leave_group and remove_member call this.
create or replace function public.stop_repeats_of(gid uuid, uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e record;
begin
  for e in
    select x.id, x.description, x.amount_cents, x.currency from public.expenses x
    where x.group_id = gid and x.repeat_interval <> 'none'
      and (x.paid_by = uid or exists (select 1 from public.expense_splits s where s.expense_id = x.id and s.user_id = uid))
    for update
  loop
    perform set_config('splitwise.quiet', 'on', true);
    update public.expenses set repeat_interval = 'none', repeat_anchor = null, updated_at = now() where id = e.id;
    perform set_config('splitwise.quiet', 'off', true);
    insert into public.activity (group_id, actor_id, kind, details)
    values (gid, auth.uid(), 'expense_updated', jsonb_build_object(
      'expense_id', e.id, 'description', e.description, 'amount_cents', e.amount_cents, 'currency', e.currency,
      'recurring', false, 'left_user', uid));
  end loop;
end;
$$;

-- "Stop repeating": any member may, even when the payer has left the group (the row rules on expenses would refuse that).
create or replace function public.stop_repeating(eid uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.expenses set repeat_interval = 'none', repeat_anchor = null, updated_at = now()
  where id = eid and public.is_group_member(group_id);
  return found;
end;
$$;

-- ------------------------------------------------------------
-- 4. Leaving and removing
-- ------------------------------------------------------------

-- Leave a group. You must be settled up first. The last member out deletes the group.
create or replace function public.leave_group(gid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(gid) then
    raise exception 'You are not a member of this group';
  end if;
  if not public.is_settled_in_group(gid, auth.uid()) then
    raise exception 'Settle up your balance before leaving the group';
  end if;

  perform public.stop_repeats_of(gid, auth.uid());
  delete from public.group_members where group_id = gid and user_id = auth.uid();
  if not exists (select 1 from public.group_members where group_id = gid) then
    delete from public.groups where id = gid;
  end if;
end;
$$;

-- Remove another member. They must be settled up first.
create or replace function public.remove_member(gid uuid, uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(gid) then
    raise exception 'You are not a member of this group';
  end if;
  if uid = auth.uid() then
    raise exception 'Use "Leave group" to remove yourself';
  end if;
  if not public.is_user_in_group(gid, uid) then
    raise exception 'That person is not in this group';
  end if;
  if not public.is_settled_in_group(gid, uid) then
    raise exception 'That member must be settled up before they can be removed';
  end if;

  perform public.stop_repeats_of(gid, uid);
  delete from public.group_members where group_id = gid and user_id = uid;
  -- They know the old invite link, so the group gets a new code (2026-12-22). Not for a name nobody joined with: that
  -- would only break the link the others are about to use.
  if not exists (select 1 from public.profiles p where p.id = uid and p.standin_group is not null) then
    update public.groups set join_code = public.new_join_code() where id = gid;
  end if;
end;
$$;

-- Names of people who left but are still on the group's expenses. Members only (profiles are hidden once you share no
-- group), so the app can say who left instead of "Former member".
create or replace function public.former_members(gid uuid)
returns table (id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name
  from public.profiles p
  where public.is_group_member(gid)
    and not public.is_user_in_group(gid, p.id)
    and (exists (select 1 from public.expenses e where e.group_id = gid and e.paid_by = p.id)
      or exists (select 1 from public.expense_splits s where s.group_id = gid and s.user_id = p.id));
$$;

revoke execute on function public.reset_repeat_count()        from public, anon, authenticated;
revoke execute on function public.stop_repeats_of(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.stop_repeating(uuid)        from public, anon;
revoke execute on function public.former_members(uuid)        from public, anon;
grant  execute on function public.stop_repeating(uuid)        to authenticated;
grant  execute on function public.former_members(uuid)        to authenticated;

-- ------------------------------------------------------------
-- 5. "That's me" keeps the shares right when the expense is edited later
-- ------------------------------------------------------------

-- "That's me": move everything from the stand-in to you (you must already be in the group), then remove the stand-in.
create or replace function public.claim_standin(sid uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  gid uuid;
  nm text;
begin
  if me is null then
    raise exception 'Not authenticated';
  end if;
  select p.standin_group, p.display_name into gid, nm from public.profiles p where p.id = sid;
  if gid is null then
    raise exception 'That person has already joined';
  end if;
  if sid = me or exists (select 1 from public.profiles p where p.id = me and p.standin_group is not null) then
    raise exception 'Not allowed';
  end if;
  if not exists (select 1 from public.group_members m where m.group_id = gid and m.user_id = me) then
    raise exception 'Join the group first';
  end if;

  perform set_config('splitwise.quiet', 'on', true);
  -- Where you and the stand-in are both on an expense, two shares become one. "Equally" (or %, shares, items) would then
  -- mean something else the next time it is edited, so it becomes "By amount" with the real amounts (2026-12-22).
  update public.expenses e set split_type = 'exact', split_details = null
    where e.group_id = gid
      and exists (select 1 from public.expense_splits d where d.expense_id = e.id and d.user_id = sid)
      and exists (select 1 from public.expense_splits s where s.expense_id = e.id and s.user_id = me);
  -- Shares: where you and the stand-in are both on an expense, add theirs to yours; hand over the rest.
  update public.expense_splits s set share_cents = s.share_cents + d.share_cents
    from public.expense_splits d
    where d.expense_id = s.expense_id and d.user_id = sid and s.user_id = me;
  delete from public.expense_splits d
    where d.user_id = sid and exists (select 1 from public.expense_splits s where s.expense_id = d.expense_id and s.user_id = me);
  update public.expense_splits set user_id = me where user_id = sid;
  -- Split inputs (exact / percent / shares / itemized) and activity details mention people by id.
  update public.expenses set split_details = replace(split_details::text, sid::text, me::text)::jsonb
    where group_id = gid and split_details::text like '%' || sid::text || '%';
  update public.expenses set paid_by = me where paid_by = sid;
  update public.expenses set created_by = me where created_by = sid;
  -- Payments between you and your stand-in cancel out.
  delete from public.payments where (from_user = sid and to_user = me) or (from_user = me and to_user = sid);
  update public.payments set from_user = me where from_user = sid;
  update public.payments set to_user = me where to_user = sid;
  update public.payments set created_by = me where created_by = sid;
  update public.expense_comments set user_id = me where user_id = sid;
  update public.activity set actor_id = me where actor_id = sid;
  update public.activity set details = replace(details::text, sid::text, me::text)::jsonb
    where group_id = gid and details::text like '%' || sid::text || '%';
  delete from public.group_members where group_id = gid and user_id = sid;
  perform set_config('splitwise.quiet', 'off', true);

  insert into public.activity (group_id, actor_id, kind, details)
  values (gid, me, 'standin_claimed', jsonb_build_object('name', nm));
  delete from auth.users where id = sid;
  return gid;
end;
$$;

-- ------------------------------------------------------------
-- 6. Tell the website's database connection about the new functions, then switch the nightly job on
-- ------------------------------------------------------------

notify pgrst, 'reload schema';

create extension if not exists pg_cron;
-- Adds the job when it isn't there and replaces it when it is.
select cron.schedule('cleanup-demo-accounts', '0 4 * * *', 'select public.cleanup_old_demo_accounts()');

-- What you should see: one row, cleanup-demo-accounts | 0 4 * * * | true
select jobname, schedule, active from cron.job where jobname = 'cleanup-demo-accounts';
