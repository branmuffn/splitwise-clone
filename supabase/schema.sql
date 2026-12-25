-- Splitwise clone schema
-- Run this whole file in the Supabase SQL Editor. It is safe to re-run, and re-running it
-- upgrades an existing database in place (existing groups and expenses are kept).
--
-- Money is stored as integers in the currency's minor unit (cents for USD, yen for JPY).
-- Columns are named *_cents for simplicity.

-- ============================================================
-- Tables
-- ============================================================

create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  display_name text not null,
  created_at   timestamptz not null default now()
);
alter table public.profiles
  add column if not exists default_currency text not null default 'USD'
    check (default_currency ~ '^[A-Z]{3}$');
-- Stand-ins (2026-11-15): people added by name before they join; see add_standin / claim_standin.
alter table public.profiles add column if not exists standin_group uuid;     -- set only for stand-ins: their one group
alter table public.profiles add column if not exists standin_added_by uuid;

create table if not exists public.groups (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(trim(name)) between 1 and 80),
  join_code  text not null unique check (join_code ~ '^([A-Z0-9]{6}|[A-Z0-9]{10})$'), -- 6: made before 2026-12-22
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.groups
  add column if not exists default_currency text not null default 'USD'
    check (default_currency ~ '^[A-Z]{3}$'),
  add column if not exists simplify_debts boolean not null default true,
  add column if not exists time_zone text; -- the creator's (set_group_time_zone); repeating expenses follow it

create table if not exists public.group_members (
  group_id  uuid not null references public.groups (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user_id_idx on public.group_members (user_id);

create table if not exists public.expenses (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  description  text not null check (char_length(trim(description)) between 1 and 120),
  amount_cents integer not null check (amount_cents > 0),
  paid_by      uuid not null references public.profiles (id) on delete cascade,
  created_by   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now()
);
alter table public.expenses
  add column if not exists currency text not null default 'USD'
    check (currency ~ '^[A-Z]{3}$'),
  add column if not exists category text not null default 'general'
    check (category in ('general', 'food', 'groceries', 'transport', 'housing', 'utilities',
                        'entertainment', 'travel', 'shopping', 'health', 'gifts', 'other')),
  add column if not exists notes text check (char_length(notes) <= 1000),
  add column if not exists expense_date date not null default current_date,
  add column if not exists split_type text not null default 'equal',
  add column if not exists updated_at timestamptz not null default now(),
  -- Raw split inputs (percentages, shares, or itemized bill) so edits reopen exactly as entered.
  add column if not exists split_details jsonb,
  add column if not exists receipt_path text check (char_length(receipt_path) <= 300),
  -- Recurring: the original expense is the template; copies are created as dates come due.
  add column if not exists repeat_interval text not null default 'none',
  add column if not exists repeat_anchor date,
  add column if not exists repeat_count integer not null default 0,
  add column if not exists recurring_source_id uuid references public.expenses (id) on delete set null,
  -- The id the phone gave an expense before sending it, so the same one sent twice is stored once (2026-12-22).
  add column if not exists client_id uuid;
create unique index if not exists expenses_client_id_idx on public.expenses (client_id);
alter table public.expenses drop constraint if exists expenses_split_type_check;
alter table public.expenses add constraint expenses_split_type_check
  check (split_type in ('equal', 'exact', 'percent', 'shares', 'itemized'));
alter table public.expenses drop constraint if exists expenses_repeat_interval_check;
alter table public.expenses add constraint expenses_repeat_interval_check
  check (repeat_interval in ('none', 'weekly', 'biweekly', 'monthly', 'yearly'));
create index if not exists expenses_group_created_idx on public.expenses (group_id, created_at desc);
-- Lets expense_splits reference (expense id, group id) together, so a split can't point
-- at a different group than its expense.
create unique index if not exists expenses_id_group_idx on public.expenses (id, group_id);

-- Who owes what for each expense. Shares always add up to the expense amount.
create table if not exists public.expense_splits (
  expense_id  uuid not null,
  group_id    uuid not null,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  share_cents integer not null check (share_cents >= 0),
  primary key (expense_id, user_id),
  foreign key (expense_id, group_id) references public.expenses (id, group_id) on delete cascade
);
create index if not exists expense_splits_group_idx on public.expense_splits (group_id);
create index if not exists expense_splits_user_idx on public.expense_splits (user_id);

-- Recorded settle-up payments: from_user paid to_user.
create table if not exists public.payments (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  from_user    uuid not null references public.profiles (id) on delete cascade,
  to_user      uuid not null references public.profiles (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  note         text check (char_length(note) <= 200),
  paid_on      date not null default current_date,
  created_by   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  check (from_user <> to_user)
);
create index if not exists payments_group_idx on public.payments (group_id, created_at desc);

-- Per-group history. Written only by triggers, so it can't be forged.
create table if not exists public.activity (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references public.groups (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete set null,
  kind       text not null,
  details    jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists activity_group_idx on public.activity (group_id, created_at desc);

create table if not exists public.expense_comments (
  id         uuid primary key default gen_random_uuid(),
  expense_id uuid not null,
  group_id   uuid not null,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body       text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  foreign key (expense_id, group_id) references public.expenses (id, group_id) on delete cascade
);
create index if not exists expense_comments_expense_idx on public.expense_comments (expense_id, created_at);

-- ============================================================
-- Profile row on signup
-- ============================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Name-only accounts (anonymous sign-in, "Start now", 2026-11-15) have no email: store '' and use the given name.
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Friend'
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- When a name-only account adds an email (Profile -> Add an email), copy it to its profile,
--    so friends' Remind buttons and the app's "no email yet" reminders stay right.
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end;
$$;

revoke execute on function public.handle_user_email_change() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- ============================================================
-- SECURITY DEFINER helpers (bypass RLS, so policies on
-- group_members can use them without infinite recursion)
-- ============================================================

create or replace function public.is_group_member(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid()
  );
$$;

create or replace function public.is_user_in_group(gid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = uid
  );
$$;

create or replace function public.shares_group_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members mine
    join public.group_members theirs on theirs.group_id = mine.group_id
    where mine.user_id = auth.uid() and theirs.user_id = other
  );
$$;

-- True when uid's balance in the group is exactly zero in every currency.
create or replace function public.is_settled_in_group(gid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(bool_and(total = 0), true)
  from (
    select currency, sum(v) as total
    from (
      select currency, amount_cents as v from public.expenses
        where group_id = gid and paid_by = uid
      union all
      select e.currency, -s.share_cents from public.expense_splits s
        join public.expenses e on e.id = s.expense_id
        where s.group_id = gid and s.user_id = uid
      union all
      select currency, amount_cents from public.payments
        where group_id = gid and from_user = uid
      union all
      select currency, -amount_cents from public.payments
        where group_id = gid and to_user = uid
    ) parts
    group by currency
  ) totals;
$$;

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

-- ============================================================
-- Group RPCs
-- ============================================================

-- Create a group with a unique 10-character join code and add the caller as a member.
drop function if exists public.create_group(text);
create or replace function public.create_group(group_name text, group_currency text default 'USD')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if group_name is null or char_length(trim(group_name)) = 0 then
    raise exception 'Group name is required';
  end if;

  insert into public.groups (name, join_code, created_by, default_currency)
  values (trim(group_name), public.new_join_code(), auth.uid(), coalesce(group_currency, 'USD'))
  returning id into new_id;

  insert into public.group_members (group_id, user_id)
  values (new_id, auth.uid());

  return new_id;
end;
$$;

-- Join a group by code. Non-members can't SELECT groups, so this looks it up for them.
create or replace function public.join_group(code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  gid uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select id into gid from public.groups where join_code = upper(trim(code));
  if gid is null then
    raise exception 'No group found with that code';
  end if;

  insert into public.group_members (group_id, user_id)
  values (gid, auth.uid())
  on conflict do nothing;

  return gid;
end;
$$;

-- Invite link preview. /join/<code> shows the group's name and member count before you join.
--    Anyone holding the code can already join, so showing its name is no extra exposure.
create or replace function public.group_invite_preview(code text)
returns table (name text, members integer)
language sql
stable
security definer
set search_path = ''
as $$
  select g.name, (select count(*)::integer from public.group_members m where m.group_id = g.id)
  from public.groups g
  where g.join_code = upper(trim(code));
$$;

revoke execute on function public.group_invite_preview(text) from public;
grant execute on function public.group_invite_preview(text) to anon, authenticated;

-- Mark a brand-new anonymous account as a stand-in in your group.
create or replace function public.add_standin(gid uuid, sid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(gid) then
    raise exception 'You are not a member of this group';
  end if;
  -- Only an account the app made a moment ago, that is in no group yet, can become a stand-in.
  if not exists (select 1 from auth.users u where u.id = sid and u.is_anonymous and u.created_at > now() - interval '5 minutes')
     or exists (select 1 from public.group_members m where m.user_id = sid)
     or exists (select 1 from public.profiles p where p.id = sid and p.standin_group is not null) then
    raise exception 'Could not add that person. Please try again.';
  end if;
  update public.profiles set standin_group = gid, standin_added_by = auth.uid() where id = sid;
  perform set_config('splitwise.quiet', 'on', true);
  insert into public.group_members (group_id, user_id) values (gid, sid);
  perform set_config('splitwise.quiet', 'off', true);
  insert into public.activity (group_id, actor_id, kind, details)
  values (gid, auth.uid(), 'standin_added', jsonb_build_object('user_id', sid));
end;
$$;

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

-- The invite page lists a group's stand-ins ("Which one are you?"). Anyone with the join code can see them, the same
-- people who can join anyway.
create or replace function public.group_standins(code text)
returns table (id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name
  from public.groups g
  join public.group_members m on m.group_id = g.id
  join public.profiles p on p.id = m.user_id
  where g.join_code = upper(trim(code)) and p.standin_group = g.id
  order by m.joined_at;
$$;

revoke execute on function public.add_standin(uuid, uuid) from public, anon;
revoke execute on function public.claim_standin(uuid) from public, anon;
revoke execute on function public.group_standins(text) from public;
grant execute on function public.add_standin(uuid, uuid) to authenticated;
grant execute on function public.claim_standin(uuid) to authenticated;
grant execute on function public.group_standins(text) to anon, authenticated;

create or replace function public.regenerate_join_code(gid uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text;
begin
  if not public.is_group_member(gid) then
    raise exception 'You are not a member of this group';
  end if;
  code := public.new_join_code();
  update public.groups set join_code = code where id = gid;
  return code;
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

-- ============================================================
-- Expense RPC: create or update an expense and its splits in one transaction.
-- SECURITY INVOKER, so row level security still applies to every write.
-- ============================================================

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
      while (new.repeat_anchor + step * (new.repeat_count + 1))::date <= public.group_today(new.group_id) loop
        new.repeat_count := new.repeat_count + 1;
      end loop;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists reset_repeat_count on public.expenses;
create trigger reset_repeat_count
  before update of repeat_interval, expense_date on public.expenses
  for each row execute function public.reset_repeat_count();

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

-- ============================================================
-- Activity log triggers
-- ============================================================

create or replace function public.log_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb := to_jsonb(coalesce(new, old));
  gid uuid := (row_data ->> case when tg_table_name = 'groups' then 'id' else 'group_id' end)::uuid;
  kind text;
  details jsonb;
begin
  -- Stand-in merges (claim_standin) move many rows at once; they write one summary entry instead.
  if current_setting('splitwise.quiet', true) = 'on' then
    return null;
  end if;
  -- Skip rows removed because their whole group is being deleted.
  if not exists (select 1 from public.groups where id = gid) then
    return null;
  end if;

  if tg_table_name = 'expenses' then
    kind := 'expense_' || case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'updated' else 'deleted' end;
    details := jsonb_build_object(
      'expense_id', row_data ->> 'id',
      'description', row_data ->> 'description',
      'amount_cents', (row_data ->> 'amount_cents')::int,
      'currency', row_data ->> 'currency',
      'recurring', (row_data ->> 'recurring_source_id') is not null);
    -- Bookkeeping updates (recurring counter, receipt path) aren't worth an activity entry.
    if tg_op = 'UPDATE' and (to_jsonb(new) - 'repeat_count' - 'receipt_path' - 'updated_at')
                          = (to_jsonb(old) - 'repeat_count' - 'receipt_path' - 'updated_at') then
      return null;
    end if;
  elsif tg_table_name = 'payments' then
    kind := 'payment_' || case tg_op when 'INSERT' then 'added' else 'deleted' end;
    details := jsonb_build_object(
      'from_user', row_data ->> 'from_user',
      'to_user', row_data ->> 'to_user',
      'amount_cents', (row_data ->> 'amount_cents')::int,
      'currency', row_data ->> 'currency');
  elsif tg_table_name = 'group_members' then
    kind := case
      when tg_op = 'INSERT' then 'member_joined'
      when (row_data ->> 'user_id')::uuid = auth.uid() then 'member_left'
      else 'member_removed' end;
    details := jsonb_build_object('user_id', row_data ->> 'user_id');
  elsif tg_table_name = 'expense_comments' then
    -- Comments removed because their expense was deleted aren't separate events.
    if not exists (select 1 from public.expenses where id = (row_data ->> 'expense_id')::uuid) then
      return null;
    end if;
    kind := 'comment_' || case tg_op when 'INSERT' then 'added' else 'deleted' end;
    details := jsonb_build_object(
      'expense_id', row_data ->> 'expense_id',
      'body', left(row_data ->> 'body', 120),
      'description', (select description from public.expenses where id = (row_data ->> 'expense_id')::uuid));
  elsif tg_table_name = 'groups' then
    if new.name is not distinct from old.name then
      return null;
    end if;
    kind := 'group_renamed';
    details := jsonb_build_object('from', old.name, 'to', new.name);
  end if;

  insert into public.activity (group_id, actor_id, kind, details)
  values (gid, auth.uid(), kind, details);
  return null;
end;
$$;

drop trigger if exists log_expense_activity on public.expenses;
create trigger log_expense_activity
  after insert or update or delete on public.expenses
  for each row execute function public.log_activity();

drop trigger if exists log_payment_activity on public.payments;
create trigger log_payment_activity
  after insert or delete on public.payments
  for each row execute function public.log_activity();

drop trigger if exists log_member_activity on public.group_members;
create trigger log_member_activity
  after insert or delete on public.group_members
  for each row execute function public.log_activity();

drop trigger if exists log_comment_activity on public.expense_comments;
create trigger log_comment_activity
  after insert or delete on public.expense_comments
  for each row execute function public.log_activity();

drop trigger if exists log_group_activity on public.groups;
create trigger log_group_activity
  after update on public.groups
  for each row execute function public.log_activity();

-- ============================================================
-- Function permissions: signed-in users only
-- ============================================================

revoke execute on function public.is_group_member(uuid)                from public, anon;
revoke execute on function public.is_user_in_group(uuid, uuid)         from public, anon;
revoke execute on function public.shares_group_with(uuid)              from public, anon;
revoke execute on function public.is_settled_in_group(uuid, uuid)      from public, anon;
revoke execute on function public.new_join_code()                      from public, anon, authenticated;
revoke execute on function public.create_group(text, text)             from public, anon;
revoke execute on function public.join_group(text)                     from public, anon;
revoke execute on function public.regenerate_join_code(uuid)           from public, anon;
revoke execute on function public.leave_group(uuid)                    from public, anon;
revoke execute on function public.remove_member(uuid, uuid)            from public, anon;
revoke execute on function public.save_expense(uuid, uuid, text, integer, text, uuid, text, text, date, text, jsonb, jsonb, text, uuid, timestamptz) from public, anon;
revoke execute on function public.materialize_recurring(uuid)          from public, anon;
revoke execute on function public.stop_repeating(uuid)                 from public, anon;
revoke execute on function public.former_members(uuid)                 from public, anon;
revoke execute on function public.stop_repeats_of(uuid, uuid)          from public, anon, authenticated;
revoke execute on function public.log_activity()                       from public, anon, authenticated;
revoke execute on function public.reset_repeat_count()                 from public, anon, authenticated;
grant  execute on function public.is_group_member(uuid)                to authenticated;
grant  execute on function public.is_user_in_group(uuid, uuid)         to authenticated;
grant  execute on function public.shares_group_with(uuid)              to authenticated;
grant  execute on function public.is_settled_in_group(uuid, uuid)      to authenticated;
grant  execute on function public.create_group(text, text)             to authenticated;
grant  execute on function public.join_group(text)                     to authenticated;
grant  execute on function public.regenerate_join_code(uuid)           to authenticated;
grant  execute on function public.leave_group(uuid)                    to authenticated;
grant  execute on function public.remove_member(uuid, uuid)            to authenticated;
grant  execute on function public.save_expense(uuid, uuid, text, integer, text, uuid, text, text, date, text, jsonb, jsonb, text, uuid, timestamptz) to authenticated;
grant  execute on function public.materialize_recurring(uuid)          to authenticated;
revoke execute on function public.group_today(uuid)                    from public, anon;
revoke execute on function public.set_group_time_zone(uuid, text)      from public, anon;
grant  execute on function public.group_today(uuid)                    to authenticated;
grant  execute on function public.set_group_time_zone(uuid, text)      to authenticated;
grant  execute on function public.stop_repeating(uuid)                 to authenticated;
grant  execute on function public.former_members(uuid)                 to authenticated;
revoke execute on function public.people_who_left(uuid)                from public, anon;
revoke execute on function public.hand_over(uuid, uuid, uuid)          from public, anon;
grant  execute on function public.people_who_left(uuid)                to authenticated;
grant  execute on function public.hand_over(uuid, uuid, uuid)          to authenticated;

-- ============================================================
-- Row level security
-- ============================================================

alter table public.profiles       enable row level security;
alter table public.groups         enable row level security;
alter table public.group_members  enable row level security;
alter table public.expenses       enable row level security;
alter table public.expense_splits enable row level security;
alter table public.payments       enable row level security;
alter table public.activity       enable row level security;
alter table public.expense_comments enable row level security;

-- profiles: see yourself and anyone you share a group with; edit only yourself.
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_group_with(id));

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- groups: members can see and edit settings; only the creator can delete.
-- Creation goes through create_group().
drop policy if exists "groups_select_member" on public.groups;
create policy "groups_select_member" on public.groups
  for select to authenticated
  using (public.is_group_member(id));

drop policy if exists "groups_update_member" on public.groups;
create policy "groups_update_member" on public.groups
  for update to authenticated
  using (public.is_group_member(id))
  with check (public.is_group_member(id));

drop policy if exists "groups_delete_creator" on public.groups;
create policy "groups_delete_creator" on public.groups
  for delete to authenticated
  using (created_by = auth.uid() and public.is_group_member(id));

-- group_members: see the member list of your own groups.
-- Joining, leaving, and removing go through RPCs.
drop policy if exists "group_members_select" on public.group_members;
create policy "group_members_select" on public.group_members
  for select to authenticated
  using (public.is_group_member(group_id));

-- expenses: members can see, add, edit, and delete expenses in their groups.
-- The payer must also be a member of the group.
drop policy if exists "expenses_select_member" on public.expenses;
create policy "expenses_select_member" on public.expenses
  for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "expenses_insert_member" on public.expenses;
create policy "expenses_insert_member" on public.expenses
  for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and created_by = auth.uid()
    and public.is_user_in_group(group_id, paid_by)
  );

drop policy if exists "expenses_update_member" on public.expenses;
create policy "expenses_update_member" on public.expenses
  for update to authenticated
  using (public.is_group_member(group_id))
  with check (
    public.is_group_member(group_id)
    and public.is_user_in_group(group_id, paid_by)
  );

drop policy if exists "expenses_delete_member" on public.expenses;
create policy "expenses_delete_member" on public.expenses
  for delete to authenticated
  using (public.is_group_member(group_id));

-- expense_splits: members can manage splits; everyone in a split must be a member.
drop policy if exists "expense_splits_select" on public.expense_splits;
create policy "expense_splits_select" on public.expense_splits
  for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "expense_splits_insert" on public.expense_splits;
create policy "expense_splits_insert" on public.expense_splits
  for insert to authenticated
  with check (public.is_group_member(group_id) and public.is_user_in_group(group_id, user_id));

drop policy if exists "expense_splits_delete" on public.expense_splits;
create policy "expense_splits_delete" on public.expense_splits
  for delete to authenticated
  using (public.is_group_member(group_id));

-- payments: members can see, record, and delete payments between members.
drop policy if exists "payments_select" on public.payments;
create policy "payments_select" on public.payments
  for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "payments_insert" on public.payments;
create policy "payments_insert" on public.payments
  for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and created_by = auth.uid()
    and public.is_user_in_group(group_id, from_user)
    and public.is_user_in_group(group_id, to_user)
  );

drop policy if exists "payments_delete" on public.payments;
create policy "payments_delete" on public.payments
  for delete to authenticated
  using (public.is_group_member(group_id));

-- activity: read-only for members.
drop policy if exists "activity_select" on public.activity;
create policy "activity_select" on public.activity
  for select to authenticated
  using (public.is_group_member(group_id));

-- expense_comments: members read; you write and delete only your own.
drop policy if exists "expense_comments_select" on public.expense_comments;
create policy "expense_comments_select" on public.expense_comments
  for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "expense_comments_insert" on public.expense_comments;
create policy "expense_comments_insert" on public.expense_comments
  for insert to authenticated
  with check (public.is_group_member(group_id) and user_id = auth.uid());

drop policy if exists "expense_comments_delete" on public.expense_comments;
create policy "expense_comments_delete" on public.expense_comments
  for delete to authenticated
  using (user_id = auth.uid() and public.is_group_member(group_id));

-- ============================================================
-- Column-level UPDATE grants
-- Supabase gives signed-in users UPDATE on every column by default, and the update policies above
-- only check membership. Without these grants any member could set groups.created_by to
-- themselves and then delete the group, or set join_code to anything.
-- SECURITY DEFINER functions (regenerate_join_code, materialize_recurring, ...) are not affected.
-- save_expense is SECURITY INVOKER, so every column it writes on edit is granted here.
-- A new column is NOT editable by signed-in users until you add it to a grant below.
-- Not granted on purpose:
--   groups:   id, join_code (only via regenerate_join_code), created_by, created_at
--   expenses: id, group_id, created_by, created_at, repeat_count, recurring_source_id, client_id
--   profiles: id, email, created_at
-- Also in supabase/migrations/20261112100000_column_update_grants.sql.
-- ============================================================

revoke update on public.groups from public, anon, authenticated;
grant update (name, default_currency, simplify_debts) on public.groups to authenticated;

revoke update on public.expenses from public, anon, authenticated;
grant update (description, amount_cents, currency, paid_by, category, notes, expense_date,
              split_type, split_details, repeat_interval, repeat_anchor, updated_at, receipt_path)
  on public.expenses to authenticated;

revoke update on public.profiles from public, anon, authenticated;
grant update (display_name, default_currency) on public.profiles to authenticated;

-- ============================================================
-- Receipt photos: private Storage bucket. Files live at <group_id>/<expense_id>/<file>,
-- and only members of that group can read, upload, or delete them.
-- ============================================================

-- First path segment as a group id, or null if it isn't a uuid.
create or replace function public.receipt_group_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when split_part(object_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(object_name, '/', 1)::uuid end;
$$;

-- Guarded: if this project doesn't let the SQL Editor manage Storage, everything else in this
-- file still applies, and a warning explains what was skipped.
do $outer$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('receipts', 'receipts', false, 5242880,
          array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'])
  on conflict (id) do update set
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
  execute $sql$drop policy if exists "receipts_select_member" on storage.objects;$sql$;
  execute $sql$create policy "receipts_select_member" on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and public.is_group_member(public.receipt_group_id(name)));$sql$;
  execute $sql$drop policy if exists "receipts_insert_member" on storage.objects;$sql$;
  execute $sql$create policy "receipts_insert_member" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_group_member(public.receipt_group_id(name)));$sql$;
  execute $sql$drop policy if exists "receipts_delete_member" on storage.objects;$sql$;
  execute $sql$create policy "receipts_delete_member" on storage.objects
  for delete to authenticated
  using (bucket_id = 'receipts' and public.is_group_member(public.receipt_group_id(name)));$sql$;
exception when others then
  raise warning 'Receipt storage setup skipped: %', sqlerrm;
end;
$outer$;

-- ============================================================
-- Live updates: stream changes to these tables over Supabase Realtime
-- (row level security still decides who receives each change).
-- ============================================================

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['expenses', 'expense_splits', 'payments', 'group_members', 'expense_comments', 'groups'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
exception when others then
  raise warning 'Realtime setup skipped: %', sqlerrm;
end;
$$;

-- ============================================================
-- Upgrade existing data: give expenses created before splits existed an
-- equal split across the group's current members (leftover cents go to the
-- earliest members). Only touches expenses that have no splits yet.
-- ============================================================

insert into public.expense_splits (expense_id, group_id, user_id, share_cents)
select e.id, e.group_id, m.user_id,
       e.amount_cents / m.n + case when m.idx < e.amount_cents % m.n then 1 else 0 end
from public.expenses e
join (
  select group_id, user_id,
         row_number() over (partition by group_id order by joined_at, user_id) - 1 as idx,
         count(*) over (partition by group_id) as n
  from public.group_members
) m on m.group_id = e.group_id
where not exists (select 1 from public.expense_splits s where s.expense_id = e.id);
