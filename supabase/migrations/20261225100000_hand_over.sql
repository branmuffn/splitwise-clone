-- "Hand over": give what is logged for someone who left to someone else in the group (Brian runs this once, by hand)
--
-- HOW TO RUN: Supabase -> SQL Editor -> New query -> paste this whole file -> Run. The website may already be live: the button
-- shows up by itself once this has run. Safe to run more than once. It runs as one step: if anything fails, nothing changes.
-- It only adds two functions. It changes no group, expense or payment by itself; that happens when someone taps "Hand over".
--
-- The same functions are in supabase/schema.sql. Tests: supabase/tests/review-fixes.mjs.
-- UNDO: drop function public.hand_over(uuid, uuid, uuid); drop function public.people_who_left(uuid);

-- Everyone who left the group but is still on something in it, for "Hand over" and so the app can name them (2026-12-25).
-- expenses and payments: how many they are on (0 when only a comment or an "Added by" is left of them). Members only.
create or replace function public.people_who_left(gid uuid)
returns table (id uuid, name text, left_at timestamptz, expenses integer, payments integer, settled boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with traces as (
    select e.paid_by as uid from public.expenses e where e.group_id = gid
    union select e.created_by from public.expenses e where e.group_id = gid
    union select s.user_id from public.expense_splits s where s.group_id = gid
    union select y.from_user from public.payments y where y.group_id = gid
    union select y.to_user from public.payments y where y.group_id = gid
    union select y.created_by from public.payments y where y.group_id = gid
    union select c.user_id from public.expense_comments c where c.group_id = gid
    union select a.actor_id from public.activity a where a.group_id = gid
  )
  select p.id, p.display_name,
    (select max(a.created_at) from public.activity a
      where a.group_id = gid and a.kind in ('member_left', 'member_removed') and a.details ->> 'user_id' = p.id::text),
    (select count(*)::integer from public.expenses e where e.group_id = gid
      and (e.paid_by = p.id or exists (select 1 from public.expense_splits s where s.expense_id = e.id and s.user_id = p.id))),
    (select count(*)::integer from public.payments y where y.group_id = gid and p.id in (y.from_user, y.to_user)),
    public.is_settled_in_group(gid, p.id)
  from traces t
  join public.profiles p on p.id = t.uid
  where public.is_group_member(gid) and not public.is_user_in_group(gid, p.id)
  order by p.display_name, p.id;
$$;

-- "Hand over" (Brian, 2026-12-25): what is logged for someone who left moves to someone in the group, so it can be edited and
-- deleted again. They were settled up, so nobody's balance changes. Comments, "Added by" and the activity list keep their name.
create or replace function public.hand_over(gid uuid, from_id uuid, to_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  nm text;
begin
  if not public.is_group_member(gid) then
    raise exception 'You are not a member of this group';
  end if;
  perform 1 from public.groups g where g.id = gid for update; -- nobody joins or hands over at the same moment
  if public.is_user_in_group(gid, from_id) then
    raise exception 'That person is in the group again, so there is nothing to hand over';
  end if;
  if not public.is_user_in_group(gid, to_id) then
    raise exception 'Choose someone who is in the group';
  end if;
  if not exists (select 1 from public.expenses e where e.group_id = gid and e.paid_by = from_id)
     and not exists (select 1 from public.expense_splits s where s.group_id = gid and s.user_id = from_id)
     and not exists (select 1 from public.payments y where y.group_id = gid and from_id in (y.from_user, y.to_user)) then
    raise exception 'This was already handed over';
  end if;
  -- Only possible with data from before 2026-12-24. Nobody can give a debt to someone else.
  if to_id <> auth.uid() and not public.is_settled_in_group(gid, from_id) then
    raise exception 'They were not settled up, so only you can take this over yourself';
  end if;
  select p.display_name into nm from public.profiles p where p.id = from_id;

  perform set_config('splitwise.quiet', 'on', true);
  -- An edit form opened before this sees a newer version. Where both are on an expense, two shares become one, so it
  -- becomes "By amount" with the real amounts (as in claim_standin).
  update public.expenses e set updated_at = now()
    where e.group_id = gid
      and (e.paid_by = from_id or exists (select 1 from public.expense_splits d where d.expense_id = e.id and d.user_id = from_id));
  update public.expenses e set split_type = 'exact', split_details = null
    where e.group_id = gid
      and exists (select 1 from public.expense_splits d where d.expense_id = e.id and d.user_id = from_id)
      and exists (select 1 from public.expense_splits s where s.expense_id = e.id and s.user_id = to_id);
  update public.expense_splits s set share_cents = s.share_cents + d.share_cents
    from public.expense_splits d
    where d.group_id = gid and d.expense_id = s.expense_id and d.user_id = from_id and s.user_id = to_id;
  delete from public.expense_splits d
    where d.group_id = gid and d.user_id = from_id
      and exists (select 1 from public.expense_splits s where s.expense_id = d.expense_id and s.user_id = to_id);
  update public.expense_splits set user_id = to_id where group_id = gid and user_id = from_id;
  update public.expenses set split_details = replace(split_details::text, from_id::text, to_id::text)::jsonb
    where group_id = gid and split_details::text like '%' || from_id::text || '%';
  update public.expenses set paid_by = to_id where group_id = gid and paid_by = from_id;
  -- Payments between the two would be from someone to themselves: they cancel out.
  delete from public.payments
    where group_id = gid and ((from_user = from_id and to_user = to_id) or (from_user = to_id and to_user = from_id));
  update public.payments set from_user = to_id where group_id = gid and from_user = from_id;
  update public.payments set to_user = to_id where group_id = gid and to_user = from_id;
  perform set_config('splitwise.quiet', 'off', true);

  insert into public.activity (group_id, actor_id, kind, details)
  values (gid, auth.uid(), 'handed_over', jsonb_build_object('from_user', from_id, 'to_user', to_id, 'name', nm));
end;
$$;

revoke execute on function public.people_who_left(uuid)                from public, anon;
revoke execute on function public.hand_over(uuid, uuid, uuid)          from public, anon;
grant  execute on function public.people_who_left(uuid)                to authenticated;
grant  execute on function public.hand_over(uuid, uuid, uuid)          to authenticated;
