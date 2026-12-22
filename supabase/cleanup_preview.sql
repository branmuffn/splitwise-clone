-- How much would the nightly clean-up remove? READS ONLY, changes nothing, shows no names or emails.
-- Works before and after 20261222100000_review_fixes.sql (same rules as its cleanup_plan()).
-- Supabase: SQL Editor -> New query -> paste this file -> Run. You get one row of counts.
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
select
  (select count(*)::int from gone_accounts) as accounts_to_remove,
  (select count(*)::int from gone_accounts a join due on due.id = a.id) as of_those_demo_or_test_accounts,
  (select count(*)::int from gone_groups) as groups_to_remove,
  (select count(*)::int from public.expenses e join gone_groups g on g.gid = e.group_id) as expenses_in_those_groups,
  (select count(*)::int from due) - (select count(*)::int from gone_accounts a join due on due.id = a.id) as demo_or_test_accounts_kept,
  (select count(*)::int from auth.users) as accounts_in_total;
