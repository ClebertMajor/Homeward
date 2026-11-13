-- Redesign (decided 2026-11-13): no crews. A night out is the only "group".
--
-- * Whoever creates a night out is its host. The host can make others co-hosts.
--   Hosts and co-hosts ("managers") end the night, cancel it, remove people, and approve
--   invites. The host can't be removed; if the host leaves, the longest-standing co-host
--   (then member) becomes host. Up to 10 people per night.
-- * Every person in a night has a personal invite code.
--     - A manager's code lets the person join right away.
--     - A member's code creates a join request the host (or a co-host) must approve.
--     - Someone who was removed from a night always needs approval to come back.
-- * Friends: you can send a friend request to someone you've been in a night out with.
--   Friends can be invited in the app; invites from members need a manager's approval
--   first, then the friend accepts or declines.
-- * You can't join or start a live night while you're already in a different live one.
-- * Location sharing, auto-end, and the session-end hook carry over from M2/M3.
--
-- Existing plans/sessions were test data tied to crews and are deleted here.

-- ---------------------------------------------------------------------------
-- Remove crews
-- ---------------------------------------------------------------------------

delete from public.plans; -- cascades to sessions, participants, locations (test data only)

drop policy "Members see their group's plans" on public.plans;
drop policy "Members see their group's sessions" on public.sessions;
drop policy "Members see who's in their group's sessions" on public.session_participants;
drop policy "See own profile and profiles of group-mates" on public.profiles;

drop function public.create_plan(uuid, text, text, timestamptz, timestamptz);
drop function public.start_session(uuid);
drop function public.join_session(uuid);
drop function public.leave_session(uuid);
drop function public.end_session(uuid);
drop function public.cancel_plan(uuid);
drop function public.set_location_sharing(uuid, text);
drop function public.create_group(text);
drop function public.rename_group(uuid, text);
drop function public.create_invite(uuid);
drop function public.revoke_invite(uuid);
drop function public.join_group(text);
drop function public.leave_group(uuid);
drop function public.set_member_role(uuid, uuid, text);
drop function public.remove_member(uuid, uuid);
drop function public.delete_my_account();

alter table public.plans drop column group_id;
alter table public.sessions drop column group_id;

drop table public.group_invites;
drop table public.group_members; -- drops its trigger too
drop table public.groups;

drop function private.group_member_removed();
drop function private.end_if_empty(uuid); -- replaced by session_participants_changed below
drop function private.remove_from_group(uuid, uuid);
drop function private.shares_group_with(uuid);
drop function private.is_group_member(uuid);
drop function private.group_role(uuid);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

alter table public.session_participants
  add column role text not null default 'member' check (role in ('host', 'cohost', 'member')),
  add column left_reason text check (left_reason in ('left', 'removed', 'ended'));

-- Exactly one host among the people still in a night.
create unique index session_participants_one_host
  on public.session_participants (session_id) where role = 'host' and left_at is null;
create index session_participants_active_user
  on public.session_participants (user_id) where left_at is null;

-- Personal invite codes: one per person per night.
create table public.session_invite_codes (
  session_id  uuid not null,
  user_id     uuid not null,
  code        text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  created_at  timestamptz not null default now(),
  primary key (session_id, user_id),
  foreign key (session_id, user_id)
    references public.session_participants (session_id, user_id) on delete cascade
);

-- Invites and join requests.
--   awaiting_host: needs a manager's OK (member invited a friend, or someone used a member's code)
--   pending:       waiting for the invitee to accept (in-app invites only)
--   accepted / declined / rejected (by a manager) / canceled: closed
create table public.session_invites (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references public.sessions (id) on delete cascade,
  invitee_id    uuid not null references auth.users (id) on delete cascade,
  invited_by    uuid references auth.users (id) on delete set null,
  via_code      boolean not null default false,
  status        text not null check (status in ('awaiting_host', 'pending', 'accepted', 'declined', 'rejected', 'canceled')),
  reviewed_by   uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  check (not (via_code and status = 'pending')) -- code requests skip straight to joined once approved
);

create unique index session_invites_one_open
  on public.session_invites (session_id, invitee_id) where status in ('awaiting_host', 'pending');
create index session_invites_invitee on public.session_invites (invitee_id);
create index session_invites_session on public.session_invites (session_id);

create table public.friendships (
  requester_id  uuid not null references auth.users (id) on delete cascade,
  addressee_id  uuid not null references auth.users (id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

-- One row per pair, whichever way round.
create unique index friendships_pair
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_addressee on public.friendships (addressee_id);

alter table public.session_invite_codes enable row level security;
alter table public.session_invites      enable row level security;
alter table public.friendships          enable row level security;

revoke all on public.session_invite_codes, public.session_invites, public.friendships from anon, authenticated;
grant select on public.session_invite_codes, public.session_invites, public.friendships to authenticated;

-- ---------------------------------------------------------------------------
-- Private helpers (security definer so policies don't recurse through RLS)
-- ---------------------------------------------------------------------------

-- Your role in a night you're still in, or null.
create function private.session_role(p_session_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select role from public.session_participants
  where session_id = p_session_id and user_id = auth.uid() and left_at is null
$$;

create function private.is_manager(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.session_role(p_session_id) in ('host', 'cohost'), false)
$$;

-- In the night now, or were (left or it ended) without being removed. Keeps your history.
create function private.was_in_session(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.session_participants
    where session_id = p_session_id and user_id = auth.uid()
      and left_reason is distinct from 'removed'
  )
$$;

-- An invite you can act on: a pending invite, or your own join request by code.
create function private.has_open_invite(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.session_invites
    where session_id = p_session_id and invitee_id = auth.uid()
      and (status = 'pending' or (status = 'awaiting_host' and via_code))
  )
$$;

create function private.can_see_session(p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.was_in_session(p_session_id) or private.has_open_invite(p_session_id)
$$;

create function private.can_see_plan(p_plan_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.sessions s where s.plan_id = p_plan_id and private.can_see_session(s.id)
  )
$$;

-- You and p_user_id were in the same night (neither removed).
create function private.shared_night_with(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.session_participants me
    join public.session_participants them on them.session_id = me.session_id
    where me.user_id = auth.uid() and them.user_id = p_user_id
      and me.left_reason is distinct from 'removed'
      and them.left_reason is distinct from 'removed'
  )
$$;

create function private.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and least(requester_id, addressee_id) = least(p_a, p_b)
      and greatest(requester_id, addressee_id) = greatest(p_a, p_b)
  )
$$;

-- Whose name you can see: yourself, people you've been out with, friends and friend
-- requests, whoever invited you, people in a night you're invited to, and people
-- invited to or asking to join a night you're in.
create function private.can_see_profile(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user_id = auth.uid()
      or private.shared_night_with(p_user_id)
      or exists (
        select 1 from public.friendships f
        where (f.requester_id = auth.uid() and f.addressee_id = p_user_id)
           or (f.addressee_id = auth.uid() and f.requester_id = p_user_id)
      )
      or exists (
        select 1 from public.session_invites i
        where i.invitee_id = auth.uid() and i.invited_by = p_user_id
      )
      or exists (
        select 1 from public.session_invites i
        join public.session_participants p on p.session_id = i.session_id
        where p.user_id = p_user_id and p.left_at is null
          and i.invitee_id = auth.uid()
          and (i.status = 'pending' or (i.status = 'awaiting_host' and i.via_code))
      )
      or exists (
        select 1 from public.session_invites i
        where i.invitee_id = p_user_id and private.session_role(i.session_id) is not null
      )
$$;

revoke all on function
  private.session_role(uuid), private.is_manager(uuid), private.was_in_session(uuid),
  private.has_open_invite(uuid), private.can_see_session(uuid), private.can_see_plan(uuid),
  private.shared_night_with(uuid), private.are_friends(uuid, uuid), private.can_see_profile(uuid)
from public, anon;
grant execute on function
  private.session_role(uuid), private.is_manager(uuid), private.was_in_session(uuid),
  private.has_open_invite(uuid), private.can_see_session(uuid), private.can_see_plan(uuid),
  private.shared_night_with(uuid), private.are_friends(uuid, uuid), private.can_see_profile(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- Read policies
-- ---------------------------------------------------------------------------

create policy "See profiles of people you know through nights and friends"
  on public.profiles for select to authenticated
  using (private.can_see_profile(id));

create policy "See plans of your nights and invites"
  on public.plans for select to authenticated
  using (private.can_see_plan(id));

create policy "See your nights and invites"
  on public.sessions for select to authenticated
  using (private.can_see_session(id));

create policy "See who's in your nights and invites"
  on public.session_participants for select to authenticated
  using (private.can_see_session(session_id));

create policy "See your own invite codes"
  on public.session_invite_codes for select to authenticated
  using (user_id = auth.uid());

-- Invitees see an in-app invite only once a manager has approved it (status 'pending').
create policy "See invites you're part of"
  on public.session_invites for select to authenticated
  using (
    (invitee_id = auth.uid() and (status <> 'awaiting_host' or via_code))
    or invited_by = auth.uid()
    or private.session_role(session_id) is not null
  );

-- A declined request is hidden from the person who sent it.
create policy "See your friendships and requests"
  on public.friendships for select to authenticated
  using (addressee_id = auth.uid() or (requester_id = auth.uid() and status <> 'declined'));

-- ---------------------------------------------------------------------------
-- Lifecycle internals
-- ---------------------------------------------------------------------------

-- Closes a night's open invites and deletes its codes (night ended or canceled).
create function private.close_invites(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.session_invites set status = 'canceled', responded_at = now()
  where session_id = p_session_id and status in ('awaiting_host', 'pending');
  delete from public.session_invite_codes where session_id = p_session_id;
end;
$$;

-- Session-end hook (M2/M3), now also marking why people left and closing invites.
create or replace function private.on_session_ended(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.session_participants
  set left_at = now(), left_reason = 'ended'
  where session_id = p_session_id and left_at is null;

  update public.session_participants
  set location_sharing = 'off', location_sharing_changed_at = now()
  where session_id = p_session_id and location_sharing <> 'off';

  delete from public.session_locations where session_id = p_session_id;
  perform private.close_invites(p_session_id);
end;
$$;

create function private.cancel_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.sessions set status = 'canceled' where id = p_session_id and status = 'scheduled';
  if found then
    perform private.close_invites(p_session_id);
  end if;
end;
$$;

-- Leaving: default reason, sharing off, point deleted (extends the M3 trigger function).
create or replace function private.participant_leaving()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.left_reason := coalesce(new.left_reason, 'left');
  new.location_sharing := 'off';
  new.location_sharing_changed_at := now();
  delete from public.session_locations
  where session_id = new.session_id and user_id = new.user_id;
  delete from public.session_invite_codes
  where session_id = new.session_id and user_id = new.user_id;
  return new;
end;
$$;

-- After someone leaves (or their account is deleted): hand off host, and end or cancel
-- the night if nobody is left.
create or replace function private.session_participants_changed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_next uuid;
begin
  select status into v_status from public.sessions where id = old.session_id;
  if v_status is null or v_status not in ('scheduled', 'active') then
    return null;
  end if;

  if not exists (
    select 1 from public.session_participants
    where session_id = old.session_id and left_at is null
  ) then
    if v_status = 'active' then
      perform private.end_session(old.session_id, 'everyone_left', null);
    else
      perform private.cancel_session(old.session_id);
    end if;
    return null;
  end if;

  if not exists (
    select 1 from public.session_participants
    where session_id = old.session_id and left_at is null and role = 'host'
  ) then
    select user_id into v_next
    from public.session_participants
    where session_id = old.session_id and left_at is null
    order by (role = 'cohost') desc, joined_at, user_id
    limit 1;
    update public.session_participants set role = 'host'
    where session_id = old.session_id and user_id = v_next;
  end if;
  return null;
end;
$$;

-- Called by pg_cron every minute (M2), now also closing invites of plans that never started.
create or replace function private.end_expired_sessions()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select s.id from public.sessions s join public.plans p on p.id = s.plan_id
    where s.status = 'scheduled' and p.expected_end_at <= now()
    for update of s skip locked
  loop
    perform private.cancel_session(v_id);
  end loop;

  for v_id in
    select id from public.sessions
    where status = 'active' and auto_end_at <= now()
    for update skip locked
  loop
    if private.end_session(v_id, 'timed_out', null) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- Location read rule (M3) without crews: active participants of an active night see
-- points of others in it who are sharing.
create or replace function private.can_see_location(p_session_id uuid, p_owner_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_owner_id = auth.uid()
      or exists (
        select 1
        from public.sessions s
        join public.session_participants viewer
          on viewer.session_id = s.id and viewer.user_id = auth.uid() and viewer.left_at is null
        join public.session_participants owner
          on owner.session_id = s.id and owner.user_id = p_owner_id and owner.left_at is null
        where s.id = p_session_id
          and s.status = 'active'
          and owner.location_sharing = 'sharing'
      )
$$;

-- 8 characters, no 0/O/1/I so codes are easy to read in the dark.
create function private.new_invite_code()
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(8);
  v_code text := '';
begin
  for i in 0..7 loop
    -- 256 is a multiple of 32, so this has no modulo bias.
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- Puts p_user_id into a night (scheduled or active). Enforces the 10-person cap and
-- "one live night at a time". Caller must hold a lock on the session row.
create function private.add_participant(p_session_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_max constant int := 10;
begin
  select status into v_status from public.sessions where id = p_session_id;
  if v_status is null or v_status not in ('scheduled', 'active') then
    raise exception 'session_not_open' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.session_participants
    where session_id = p_session_id and user_id = p_user_id and left_at is null
  ) then
    return;
  end if;
  if (select count(*) from public.session_participants
      where session_id = p_session_id and left_at is null) >= v_max then
    raise exception 'night_full' using errcode = '23514';
  end if;
  if v_status = 'active' and exists (
    select 1 from public.session_participants sp
    join public.sessions s on s.id = sp.session_id
    where sp.user_id = p_user_id and sp.left_at is null and s.status = 'active' and s.id <> p_session_id
  ) then
    raise exception 'already_out' using errcode = '23505';
  end if;

  insert into public.session_participants (session_id, user_id, role)
  values (p_session_id, p_user_id, 'member')
  on conflict (session_id, user_id) do update
    set left_at = null, left_reason = null, joined_at = now(), role = 'member',
        location_sharing = 'off', location_sharing_changed_at = null;

  -- Any other open invites for them to this night are now done.
  update public.session_invites set status = 'accepted', responded_at = now()
  where session_id = p_session_id and invitee_id = p_user_id and status in ('awaiting_host', 'pending');
end;
$$;

create function private.require_profile()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_required' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

revoke all on function
  private.close_invites(uuid),
  private.on_session_ended(uuid),
  private.cancel_session(uuid),
  private.participant_leaving(),
  private.session_participants_changed(),
  private.end_expired_sessions(),
  private.new_invite_code(),
  private.add_participant(uuid, uuid),
  private.require_profile()
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC): nights
-- ---------------------------------------------------------------------------

create function public.create_night(
  p_title text,
  p_place_name text,
  p_starts_at timestamptz,
  p_expected_end_at timestamptz
)
returns public.sessions
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_profile();
  v_plan_id uuid;
  v_session public.sessions;
begin
  if p_starts_at is null or p_expected_end_at is null
     or p_starts_at < now() - interval '1 hour'
     or p_starts_at > now() + interval '14 days'
     or p_expected_end_at <= p_starts_at
     or p_expected_end_at > p_starts_at + interval '18 hours' then
    raise exception 'invalid_plan_time' using errcode = '22023';
  end if;

  insert into public.plans (created_by, title, place_name, starts_at, expected_end_at)
  values (v_uid, btrim(p_title), nullif(btrim(coalesce(p_place_name, '')), ''), p_starts_at, p_expected_end_at)
  returning id into v_plan_id;

  insert into public.sessions (plan_id) values (v_plan_id) returning * into v_session;
  insert into public.session_participants (session_id, user_id, role) values (v_session.id, v_uid, 'host');
  return v_session;
end;
$$;

-- Anyone in the night can start it (whoever heads out first).
create function public.start_session(p_session_id uuid)
returns public.sessions
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_session public.sessions;
  v_expected_end timestamptz;
begin
  select s.* into v_session from public.sessions s where s.id = p_session_id for update;
  if v_session.id is null or private.session_role(p_session_id) is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_session.status = 'active' then
    return v_session; -- already started (idempotent)
  end if;
  if v_session.status <> 'scheduled' then
    raise exception 'session_not_startable' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.session_participants sp join public.sessions s on s.id = sp.session_id
    where sp.user_id = v_uid and sp.left_at is null and s.status = 'active'
  ) then
    raise exception 'already_out' using errcode = '23505';
  end if;

  select expected_end_at into v_expected_end from public.plans where id = v_session.plan_id;

  update public.sessions
  set status = 'active',
      started_at = now(),
      started_by = v_uid,
      auto_end_at = least(greatest(v_expected_end, now()) + interval '4 hours', now() + interval '12 hours')
  where id = p_session_id
  returning * into v_session;
  return v_session;
end;
$$;

-- Leave for yourself. The host role passes on; the last one out ends (or cancels) the night.
create function public.leave_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  perform 1 from public.sessions where id = p_session_id for update;
  update public.session_participants set left_at = now(), left_reason = 'left'
  where session_id = p_session_id and user_id = v_uid and left_at is null;
end;
$$;

create function public.end_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
begin
  select status into v_status from public.sessions where id = p_session_id for update;
  if v_status = 'ended' and private.was_in_session(p_session_id) then
    return; -- already over (idempotent; nobody is a host anymore)
  end if;
  if not private.is_manager(p_session_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform private.end_session(p_session_id, 'ended_by_admin', v_uid);
end;
$$;

create function public.cancel_plan(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
begin
  perform private.require_user();
  select status into v_status from public.sessions where id = p_session_id for update;
  if v_status is null or not private.is_manager(p_session_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_status = 'canceled' then
    return;
  end if;
  if v_status <> 'scheduled' then
    raise exception 'session_not_cancelable' using errcode = '22023';
  end if;
  perform private.cancel_session(p_session_id);
end;
$$;

-- The host makes someone a co-host, or back to a regular member.
create function public.set_participant_role(p_session_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  perform 1 from public.sessions where id = p_session_id for update;
  if private.session_role(p_session_id) is distinct from 'host' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('cohost', 'member') or p_user_id = v_uid then
    raise exception 'invalid_role_change' using errcode = '22023';
  end if;
  update public.session_participants set role = p_role
  where session_id = p_session_id and user_id = p_user_id and left_at is null;
  if not found then
    raise exception 'not_in_night' using errcode = 'P0002';
  end if;
end;
$$;

-- Host removes anyone else; co-hosts remove regular members only. Removed people lose
-- access to the night and need approval to come back.
create function public.remove_participant(p_session_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_my_role text;
  v_their_role text;
begin
  perform 1 from public.sessions where id = p_session_id for update;
  v_my_role := private.session_role(p_session_id);
  select role into v_their_role from public.session_participants
  where session_id = p_session_id and user_id = p_user_id and left_at is null;

  if p_user_id = v_uid or v_their_role is null
     or not (v_my_role = 'host' or (v_my_role = 'cohost' and v_their_role = 'member')) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.session_participants set left_at = now(), left_reason = 'removed'
  where session_id = p_session_id and user_id = p_user_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC): invites
-- ---------------------------------------------------------------------------

-- Your personal code for a night (created on first ask).
create function public.my_invite_code(p_session_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
  v_code text;
begin
  select status into v_status from public.sessions where id = p_session_id;
  if v_status is null or private.session_role(p_session_id) is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_status not in ('scheduled', 'active') then
    raise exception 'session_not_open' using errcode = '22023';
  end if;

  select code into v_code from public.session_invite_codes
  where session_id = p_session_id and user_id = v_uid;
  while v_code is null loop
    begin
      insert into public.session_invite_codes (session_id, user_id, code)
      values (p_session_id, v_uid, private.new_invite_code())
      on conflict (session_id, user_id) do nothing
      returning code into v_code;
      if v_code is null then
        select code into v_code from public.session_invite_codes
        where session_id = p_session_id and user_id = v_uid;
      end if;
    exception when unique_violation then
      -- Code collision (astronomically rare): try another.
    end;
  end loop;
  return v_code;
end;
$$;

-- Join with someone's code. Returns {session_id, status}: 'joined' or 'requested'.
create function public.join_with_code(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_profile();
  v_session_id uuid;
  v_owner uuid;
  v_owner_role text;
  v_was_removed boolean;
begin
  select c.session_id, c.user_id, p.role
  into v_session_id, v_owner, v_owner_role
  from public.session_invite_codes c
  join public.session_participants p on p.session_id = c.session_id and p.user_id = c.user_id and p.left_at is null
  join public.sessions s on s.id = c.session_id and s.status in ('scheduled', 'active')
  where c.code = upper(btrim(coalesce(p_code, '')));

  if v_session_id is null then
    -- Same error for unknown, ended, and orphaned codes: reveals nothing.
    raise exception 'invalid_invite' using errcode = '22023';
  end if;

  perform 1 from public.sessions where id = v_session_id for update;

  if exists (select 1 from public.session_participants
             where session_id = v_session_id and user_id = v_uid and left_at is null) then
    return jsonb_build_object('session_id', v_session_id, 'status', 'joined');
  end if;

  -- Already approved by a manager (in-app invite): the code just accepts it.
  if exists (select 1 from public.session_invites
             where session_id = v_session_id and invitee_id = v_uid and status = 'pending') then
    perform private.add_participant(v_session_id, v_uid);
    return jsonb_build_object('session_id', v_session_id, 'status', 'joined');
  end if;

  select exists (select 1 from public.session_participants
                 where session_id = v_session_id and user_id = v_uid and left_reason = 'removed')
  into v_was_removed;

  if v_owner_role in ('host', 'cohost') and not v_was_removed then
    perform private.add_participant(v_session_id, v_uid);
    return jsonb_build_object('session_id', v_session_id, 'status', 'joined');
  end if;

  if not exists (select 1 from public.session_invites
                 where session_id = v_session_id and invitee_id = v_uid and status = 'awaiting_host') then
    insert into public.session_invites (session_id, invitee_id, invited_by, via_code, status)
    values (v_session_id, v_uid, v_owner, true, 'awaiting_host');
  end if;
  return jsonb_build_object('session_id', v_session_id, 'status', 'requested');
end;
$$;

-- Invite friends to a night you're in. Managers' invites go straight to the friend;
-- members' invites wait for a manager. Skips people already in or already invited.
-- Returns how many invites were created.
create function public.invite_friends(p_session_id uuid, p_user_ids uuid[])
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
  v_role text;
  v_friend uuid;
  v_count integer := 0;
begin
  select status into v_status from public.sessions where id = p_session_id for update;
  v_role := private.session_role(p_session_id);
  if v_status is null or v_role is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_status not in ('scheduled', 'active') then
    raise exception 'session_not_open' using errcode = '22023';
  end if;
  if p_user_ids is null or cardinality(p_user_ids) > 20 then
    raise exception 'invalid_invite_list' using errcode = '22023';
  end if;

  for v_friend in select distinct unnest(p_user_ids) loop
    if v_friend is null or v_friend = v_uid or not private.are_friends(v_uid, v_friend) then
      raise exception 'not_friends' using errcode = '42501';
    end if;
    if exists (select 1 from public.session_participants
               where session_id = p_session_id and user_id = v_friend and left_at is null)
       or exists (select 1 from public.session_invites
                  where session_id = p_session_id and invitee_id = v_friend
                    and status in ('awaiting_host', 'pending')) then
      continue;
    end if;
    insert into public.session_invites (session_id, invitee_id, invited_by, status)
    values (p_session_id, v_friend, v_uid,
            case when v_role in ('host', 'cohost') then 'pending' else 'awaiting_host' end);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- The invitee accepts or declines an in-app invite.
create function public.respond_to_invite(p_invite_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_profile();
  v_invite public.session_invites;
begin
  select i.* into v_invite from public.session_invites i where i.id = p_invite_id;
  if v_invite.id is null or v_invite.invitee_id <> v_uid then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform 1 from public.sessions where id = v_invite.session_id for update;
  select i.* into v_invite from public.session_invites i where i.id = p_invite_id for update;
  if v_invite.status <> 'pending' then
    raise exception 'invite_not_open' using errcode = '22023';
  end if;

  if coalesce(p_accept, false) then
    perform private.add_participant(v_invite.session_id, v_uid);
  else
    update public.session_invites set status = 'declined', responded_at = now() where id = p_invite_id;
  end if;
end;
$$;

-- A manager approves or rejects an invite or join request that's waiting for them.
-- Approved code requests join right away; approved in-app invites go to the friend.
create function public.review_invite(p_invite_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_invite public.session_invites;
begin
  select i.* into v_invite from public.session_invites i where i.id = p_invite_id;
  if v_invite.id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform 1 from public.sessions where id = v_invite.session_id for update;
  if not private.is_manager(v_invite.session_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select i.* into v_invite from public.session_invites i where i.id = p_invite_id for update;
  if v_invite.status <> 'awaiting_host' then
    raise exception 'invite_not_open' using errcode = '22023';
  end if;

  if not coalesce(p_approve, false) then
    update public.session_invites
    set status = 'rejected', reviewed_by = v_uid, responded_at = now()
    where id = p_invite_id;
  elsif v_invite.via_code then
    update public.session_invites set reviewed_by = v_uid where id = p_invite_id;
    perform private.add_participant(v_invite.session_id, v_invite.invitee_id);
  else
    update public.session_invites set status = 'pending', reviewed_by = v_uid where id = p_invite_id;
  end if;
end;
$$;

-- Withdraw an open invite: whoever sent it, a manager, or the requester (own code request).
create function public.cancel_invite(p_invite_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_invite public.session_invites;
begin
  select i.* into v_invite from public.session_invites i where i.id = p_invite_id for update;
  if v_invite.id is null
     or not (v_invite.invited_by = v_uid
             or private.is_manager(v_invite.session_id)
             or (v_invite.invitee_id = v_uid and v_invite.via_code)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.session_invites set status = 'canceled', responded_at = now()
  where id = p_invite_id and status in ('awaiting_host', 'pending');
end;
$$;

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC): friends
-- ---------------------------------------------------------------------------

-- Send a request to someone you've been out with. If they already asked you, you're now
-- friends. Returns 'pending' or 'accepted'. A request they declined stays quietly pending.
create function public.send_friend_request(p_user_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_profile();
  v_row public.friendships;
begin
  if p_user_id is null or p_user_id = v_uid or not private.shared_night_with(p_user_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select f.* into v_row from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_uid, p_user_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, p_user_id)
  for update;

  if v_row.requester_id is null then
    insert into public.friendships (requester_id, addressee_id) values (v_uid, p_user_id)
    on conflict do nothing;
    return 'pending';
  end if;
  if v_row.status = 'accepted' then
    return 'accepted';
  end if;
  if v_row.requester_id = p_user_id and v_row.status = 'pending' then
    update public.friendships set status = 'accepted', responded_at = now()
    where requester_id = p_user_id and addressee_id = v_uid;
    return 'accepted';
  end if;
  if v_row.requester_id = p_user_id and v_row.status = 'declined' then
    -- You declined them before and changed your mind: it's your request now.
    delete from public.friendships where requester_id = p_user_id and addressee_id = v_uid;
    insert into public.friendships (requester_id, addressee_id) values (v_uid, p_user_id);
    return 'pending';
  end if;
  return 'pending'; -- your own request, pending or declined (never revealed)
end;
$$;

create function public.respond_to_friend_request(p_user_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  update public.friendships
  set status = case when coalesce(p_accept, false) then 'accepted' else 'declined' end,
      responded_at = now()
  where requester_id = p_user_id and addressee_id = v_uid and status = 'pending';
  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Unfriend, or withdraw your own request. A request you sent that they declined stays
-- (so it can't be re-sent over and over).
create function public.remove_friend(p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  delete from public.friendships
  where ((requester_id = v_uid and addressee_id = p_user_id and status <> 'declined')
      or (requester_id = p_user_id and addressee_id = v_uid));
end;
$$;

-- ---------------------------------------------------------------------------
-- Recreated without crews
-- ---------------------------------------------------------------------------

-- M3 sharing control, now checking night membership instead of crew membership.
create function public.set_location_sharing(p_session_id uuid, p_state text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_session public.sessions;
  v_current text;
begin
  if p_state is null or p_state not in ('off', 'sharing', 'paused') then
    raise exception 'invalid_sharing_state' using errcode = '22023';
  end if;

  select s.* into v_session from public.sessions s where s.id = p_session_id for update;
  if v_session.id is null or not exists (
    select 1 from public.session_participants where session_id = p_session_id and user_id = v_uid
  ) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select location_sharing into v_current
  from public.session_participants
  where session_id = p_session_id and user_id = v_uid and left_at is null
  for update;

  if p_state = 'sharing' then
    if v_session.status <> 'active' then
      raise exception 'session_not_active' using errcode = '22023';
    end if;
    if v_current is null then
      raise exception 'not_in_session' using errcode = '42501';
    end if;
  end if;

  if v_current is null then
    delete from public.session_locations where session_id = p_session_id and user_id = v_uid;
    return 'off';
  end if;

  if v_current <> p_state then
    update public.session_participants
    set location_sharing = p_state, location_sharing_changed_at = now()
    where session_id = p_session_id and user_id = v_uid;
  end if;

  if p_state <> 'sharing' then
    delete from public.session_locations where session_id = p_session_id and user_id = v_uid;
  end if;
  return p_state;
end;
$$;

-- Delete your account and everything tied to it. Leaving triggers hand off host and end
-- empty nights; the rest cascades from auth.users.
create function public.delete_my_account()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  update public.session_participants set left_at = now(), left_reason = 'left'
  where user_id = v_uid and left_at is null;
  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function
  public.create_night(text, text, timestamptz, timestamptz),
  public.start_session(uuid),
  public.leave_session(uuid),
  public.end_session(uuid),
  public.cancel_plan(uuid),
  public.set_participant_role(uuid, uuid, text),
  public.remove_participant(uuid, uuid),
  public.my_invite_code(uuid),
  public.join_with_code(text),
  public.invite_friends(uuid, uuid[]),
  public.respond_to_invite(uuid, boolean),
  public.review_invite(uuid, boolean),
  public.cancel_invite(uuid),
  public.send_friend_request(uuid),
  public.respond_to_friend_request(uuid, boolean),
  public.remove_friend(uuid),
  public.set_location_sharing(uuid, text),
  public.delete_my_account()
from public, anon;

grant execute on function
  public.create_night(text, text, timestamptz, timestamptz),
  public.start_session(uuid),
  public.leave_session(uuid),
  public.end_session(uuid),
  public.cancel_plan(uuid),
  public.set_participant_role(uuid, uuid, text),
  public.remove_participant(uuid, uuid),
  public.my_invite_code(uuid),
  public.join_with_code(text),
  public.invite_friends(uuid, uuid[]),
  public.respond_to_invite(uuid, boolean),
  public.review_invite(uuid, boolean),
  public.cancel_invite(uuid),
  public.send_friend_request(uuid),
  public.respond_to_friend_request(uuid, boolean),
  public.remove_friend(uuid),
  public.set_location_sharing(uuid, text),
  public.delete_my_account()
to authenticated;
