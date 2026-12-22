-- Did the bugs fixed on 2026-12-22 leave anything behind in old data? READS ONLY, changes nothing, shows no names,
-- titles, amounts or emails. Works before and after 20261222100000_review_fixes.sql.
-- Supabase: SQL Editor -> New query -> paste this file -> Run. You get one row per check: how many, and in how many groups.
-- These are things to look at, not proof of a mistake (two equal payments in a day can both be real). Nothing here is
-- repaired automatically: money already recorded is for the people in the group to change.
with
-- Copies of a repeating expense that were added for a date up to one that already had its copy (H3).
again as (
  select c.id, c.group_id from public.expenses c
  where exists (select 1 from public.expenses o where o.recurring_source_id = c.recurring_source_id
                and o.created_at < c.created_at and c.expense_date <= o.expense_date)
),
-- Everyone in an expense: who paid and who has a share.
involved as (
  select e.id, e.group_id, e.paid_by as uid from public.expenses e
  union select s.expense_id, s.group_id, s.user_id from public.expense_splits s
),
gone as (
  select i.* from involved i
  where not exists (select 1 from public.group_members m where m.group_id = i.group_id and m.user_id = i.uid)
),
left_at as (
  select a.group_id, a.details ->> 'user_id' as uid, max(a.created_at) as at from public.activity a
  where a.kind in ('member_left', 'member_removed') group by 1, 2
),
after_leaving as (
  select distinct e.id, e.group_id from public.expenses e
  join gone on gone.id = e.id
  join left_at l on l.group_id = e.group_id and l.uid = gone.uid::text
  where e.recurring_source_id is not null and e.created_at > l.at
),
still_repeating as (
  select distinct e.id, e.group_id from public.expenses e join gone on gone.id = e.id where e.repeat_interval <> 'none'
),
-- You can only leave when you're settled up, so someone who left should be at zero in every currency.
owed as (
  select e.group_id, e.paid_by as uid, e.currency, e.amount_cents::bigint as v from public.expenses e
  union all select s.group_id, s.user_id, e.currency, -s.share_cents from public.expense_splits s join public.expenses e on e.id = s.expense_id
  union all select p.group_id, p.from_user, p.currency, p.amount_cents from public.payments p
  union all select p.group_id, p.to_user, p.currency, -p.amount_cents from public.payments p
),
unsettled as (
  select distinct x.group_id, x.uid from (select group_id, uid, currency from owed group by 1, 2, 3 having sum(v) <> 0) x
  where not exists (select 1 from public.group_members m where m.group_id = x.group_id and m.user_id = x.uid)
),
-- Old clean-up (H1): shares that vanished, and deletions with no person behind them.
lopsided as (
  select e.id, e.group_id from public.expenses e
  where e.amount_cents <> (select coalesce(sum(s.share_cents), 0) from public.expense_splits s where s.expense_id = e.id)
),
nobody_deleted as (
  select a.id, a.group_id from public.activity a where a.kind in ('expense_deleted', 'payment_deleted') and a.actor_id is null
),
-- "That's me" (M4): the shares no longer follow from Equally, By %, By shares or the items.
typed as (
  select e.id, e.group_id, e.split_type, e.amount_cents, x.key as uid, x.value::numeric as v
  from public.expenses e, lateral jsonb_each_text(case when jsonb_typeof(e.split_details -> 'values') = 'object' then e.split_details -> 'values' else '{}' end) x
  where e.split_type in ('percent', 'shares') and x.value ~ '^\s*[0-9]+([.][0-9]*)?\s*$'
),
merged as (
  select e.id, e.group_id from public.expenses e join public.expense_splits s on s.expense_id = e.id
  where e.split_type = 'equal' group by 1, 2 having max(s.share_cents) - min(s.share_cents) > 1
  union
  select t.id, t.group_id from (select *, sum(v) over (partition by id) as total from typed) t
  left join public.expense_splits s on s.expense_id = t.id and s.user_id::text = t.uid
  where t.total > 0 and ((t.split_type = 'percent' and abs(t.total - 100) > 0.01)
    or abs(coalesce(s.share_cents, 0) - t.amount_cents * t.v / t.total) > 1)
  union
  select e.id, e.group_id from public.expenses e,
    lateral jsonb_array_elements(case when jsonb_typeof(e.split_details -> 'items') = 'array' then e.split_details -> 'items' else '[]' end) i
  where e.split_type = 'itemized' and jsonb_typeof(i -> 'user_ids') = 'array'
    and (select count(*) <> count(distinct u) from jsonb_array_elements_text(i -> 'user_ids') u)
),
-- The same expense or payment entered twice close together (H5, M2).
twice as (
  select e.id, e.group_id from public.expenses e
  where e.recurring_source_id is null and exists (select 1 from public.expenses o
    where o.group_id = e.group_id and o.id <> e.id and o.recurring_source_id is null
      and (o.created_by, o.paid_by, o.description, o.amount_cents, o.currency, o.expense_date)
        = (e.created_by, e.paid_by, e.description, e.amount_cents, e.currency, e.expense_date)
      and (o.created_at, o.id) < (e.created_at, e.id) and e.created_at - o.created_at < interval '1 hour')
),
paid_twice as (
  select p.id, p.group_id from public.payments p
  where exists (select 1 from public.payments o
    where o.group_id = p.group_id and o.id <> p.id
      and (o.from_user, o.to_user, o.amount_cents, o.currency) = (p.from_user, p.to_user, p.amount_cents, p.currency)
      and (o.created_at, o.id) < (p.created_at, p.id) and p.created_at - o.created_at < interval '1 day')
),
odd_dates as (
  select e.id, e.group_id from public.expenses e where e.expense_date < '2000-01-01' or e.expense_date > current_date + 366
  union all
  select p.id, p.group_id from public.payments p where p.paid_on < '2000-01-01' or p.paid_on > current_date + 366
)
select 1 as nr, 'Repeating expense: a copy added again for a date already covered (H3)' as what_to_look_at, count(*)::int as how_many, count(distinct group_id)::int as in_groups from again
union all select 2, 'Repeating expense: a copy added after someone in it had left (H4)', count(*)::int, count(distinct group_id)::int from after_leaving
union all select 3, 'Repeating expense: still set to repeat although someone in it left (H4)', count(*)::int, count(distinct group_id)::int from still_repeating
union all select 4, 'People who left a group but are not at zero there (H1, H2, H4)', count(*)::int, count(distinct group_id)::int from unsettled
union all select 5, 'Expenses whose shares do not add up to the amount (H1)', count(*)::int, count(distinct group_id)::int from lopsided
union all select 6, 'Expenses or payments deleted with no person behind it: the old clean-up, or an account deleted since (H1)', count(*)::int, count(distinct group_id)::int from nobody_deleted
union all select 7, 'Expenses whose shares changed when someone tapped "That''s me" (M4)', count(*)::int, count(distinct group_id)::int from merged
union all select 8, 'Same expense entered twice within an hour (H5)', count(*)::int, count(distinct group_id)::int from twice
union all select 9, 'Same payment recorded twice within a day (M2)', count(*)::int, count(distinct group_id)::int from paid_twice
union all select 10, 'Dates before 2000 or more than a year ahead (L3)', count(*)::int, count(distinct group_id)::int from odd_dates
order by nr;
