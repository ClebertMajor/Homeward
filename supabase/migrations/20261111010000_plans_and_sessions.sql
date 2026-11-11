-- M2: plans and sessions.
--
-- A plan is a night out for a group (name, place, start, expected end). Each plan has
-- exactly one session, which moves through:
--
--   scheduled --start--> active --end--> ended
--       \--cancel--> canceled
--
-- Rules (decided 2026-11-11):
-- * Any group member can create a plan and start its session (tap to start; never automatic).
-- * Owners/admins can end a session for everyone. Anyone can leave; when the last
--   participant leaves, the session ends.
-- * The server ends forgotten sessions: 4h after the expected end, and never more than 12h
--   after starting (pg_cron, every minute). Location sharing (M3) stops when a session ends.
-- * At most one active session per group.
-- * private.on_session_ended() is the single cleanup hook later milestones extend
--   (delete locations in M3, cancel check-in timers in M4).

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.plans (
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid not null references public.groups (id) on delete cascade,
  created_by       uuid references auth.users (id) on delete set null,
  title            text not null check (char_length(btrim(title)) between 1 and 60),
  place_name       text check (place_name is null or char_length(btrim(place_name)) between 1 and 100),
  starts_at        timestamptz not null,
  expected_end_at  timestamptz not null,
  created_at       timestamptz not null default now(),
  check (expected_end_at > starts_at),
  check (expected_end_at <= starts_at + interval '18 hours')
);

create index plans_group_id on public.plans (group_id);

create table public.sessions (
  id           uuid primary key default gen_random_uuid(),
  plan_id      uuid not null unique references public.plans (id) on delete cascade,
  group_id     uuid not null references public.groups (id) on delete cascade,
  status       text not null default 'scheduled'
                 check (status in ('scheduled', 'active', 'ended', 'canceled')),
  started_at   timestamptz,
  started_by   uuid references auth.users (id) on delete set null,
  auto_end_at  timestamptz,
  ended_at     timestamptz,
  ended_by     uuid references auth.users (id) on delete set null,
  end_reason   text check (end_reason in ('ended_by_admin', 'everyone_left', 'timed_out')),
  created_at   timestamptz not null default now(),
  -- Shape of each state, so a half-updated row can't exist.
  check (status <> 'active' or (started_at is not null and auto_end_at is not null and ended_at is null)),
  check (status <> 'ended' or (started_at is not null and ended_at is not null and end_reason is not null)),
  check (status <> 'scheduled' or (started_at is null and ended_at is null))
);

create unique index sessions_one_active_per_group on public.sessions (group_id) where status = 'active';
create index sessions_auto_end on public.sessions (auto_end_at) where status = 'active';

create table public.session_participants (
  session_id  uuid not null references public.sessions (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  joined_at   timestamptz not null default now(),
  left_at     timestamptz,
  primary key (session_id, user_id)
);

create index session_participants_user_id on public.session_participants (user_id);

alter table public.plans                enable row level security;
alter table public.sessions             enable row level security;
alter table public.session_participants enable row level security;

revoke all on public.plans, public.sessions, public.session_participants from anon, authenticated;
grant select on public.plans, public.sessions, public.session_participants to authenticated;

-- ---------------------------------------------------------------------------
-- Read policies: group members only
-- ---------------------------------------------------------------------------

create policy "Members see their group's plans"
  on public.plans for select to authenticated
  using (private.is_group_member(group_id));

create policy "Members see their group's sessions"
  on public.sessions for select to authenticated
  using (private.is_group_member(group_id));

create policy "Members see who's in their group's sessions"
  on public.session_participants for select to authenticated
  using (exists (
    select 1 from public.sessions s
    where s.id = session_id and private.is_group_member(s.group_id)
  ));

-- ---------------------------------------------------------------------------
-- Lifecycle internals
-- ---------------------------------------------------------------------------

-- Cleanup hook: runs exactly once, when a session becomes 'ended'.
-- M3 adds: delete session location rows. M4 adds: cancel pending check-ins.
create function private.on_session_ended(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.session_participants
  set left_at = coalesce(left_at, now())
  where session_id = p_session_id;
end;
$$;

create function private.end_session(p_session_id uuid, p_reason text, p_by uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update public.sessions
  set status = 'ended', ended_at = now(), end_reason = p_reason, ended_by = p_by
  where id = p_session_id and status = 'active';
  if not found then
    return false; -- already ended (idempotent)
  end if;
  perform private.on_session_ended(p_session_id);
  return true;
end;
$$;

-- Ends the session if nobody is left in it.
create function private.end_if_empty(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.session_participants
    where session_id = p_session_id and left_at is null
  ) then
    perform private.end_session(p_session_id, 'everyone_left', null);
  end if;
end;
$$;

-- Participants leaving (or being deleted with their account) can empty a session.
create function private.session_participants_changed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.sessions where id = old.session_id and status = 'active') then
    perform private.end_if_empty(old.session_id);
  end if;
  return null;
end;
$$;

create trigger session_participants_left
  after update of left_at on public.session_participants
  for each row when (old.left_at is null and new.left_at is not null)
  execute function private.session_participants_changed();

create trigger session_participants_deleted
  after delete on public.session_participants
  for each row
  execute function private.session_participants_changed();

-- Leaving or being removed from a group also takes you out of its active session.
create function private.group_member_removed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.session_participants sp
  set left_at = now()
  from public.sessions s
  where sp.session_id = s.id
    and s.group_id = old.group_id
    and s.status = 'active'
    and sp.user_id = old.user_id
    and sp.left_at is null;
  return null;
end;
$$;

create trigger group_members_removed
  after delete on public.group_members
  for each row
  execute function private.group_member_removed();

-- Called by pg_cron every minute. Safe to run any time; idempotent.
-- Ends forgotten active sessions and cancels plans that never started.
create function private.end_expired_sessions()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  update public.sessions s
  set status = 'canceled'
  from public.plans p
  where p.id = s.plan_id and s.status = 'scheduled' and p.expected_end_at <= now();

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

-- Internal only: never callable by clients.
revoke all on function
  private.on_session_ended(uuid),
  private.end_session(uuid, text, uuid),
  private.end_if_empty(uuid),
  private.session_participants_changed(),
  private.group_member_removed(),
  private.end_expired_sessions()
from public, anon, authenticated;

select cron.schedule('end-expired-sessions', '* * * * *', $$select private.end_expired_sessions()$$);

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

create function public.create_plan(
  p_group_id uuid,
  p_title text,
  p_place_name text,
  p_starts_at timestamptz,
  p_expected_end_at timestamptz
)
returns public.sessions
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_plan_id uuid;
  v_session public.sessions;
begin
  if not private.is_group_member(p_group_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_starts_at is null or p_expected_end_at is null
     or p_starts_at < now() - interval '1 hour'
     or p_starts_at > now() + interval '14 days' then
    raise exception 'invalid_plan_time' using errcode = '22023';
  end if;
  if p_expected_end_at <= p_starts_at or p_expected_end_at > p_starts_at + interval '18 hours' then
    raise exception 'invalid_plan_time' using errcode = '22023';
  end if;

  insert into public.plans (group_id, created_by, title, place_name, starts_at, expected_end_at)
  values (p_group_id, v_uid, btrim(p_title), nullif(btrim(coalesce(p_place_name, '')), ''),
          p_starts_at, p_expected_end_at)
  returning id into v_plan_id;

  insert into public.sessions (plan_id, group_id) values (v_plan_id, p_group_id)
  returning * into v_session;
  return v_session;
end;
$$;

-- Any member can start a scheduled session. The starter joins it.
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
  if v_session.id is null or not private.is_group_member(v_session.group_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_session.status = 'active' then
    return v_session; -- already started (idempotent)
  end if;
  if v_session.status <> 'scheduled' then
    raise exception 'session_not_startable' using errcode = '22023';
  end if;
  if exists (select 1 from public.sessions where group_id = v_session.group_id and status = 'active') then
    raise exception 'session_already_active' using errcode = '23505';
  end if;

  select expected_end_at into v_expected_end from public.plans where id = v_session.plan_id;

  update public.sessions
  set status = 'active',
      started_at = now(),
      started_by = v_uid,
      auto_end_at = least(greatest(v_expected_end, now()) + interval '4 hours', now() + interval '12 hours')
  where id = p_session_id
  returning * into v_session;

  insert into public.session_participants (session_id, user_id) values (p_session_id, v_uid)
  on conflict (session_id, user_id) do update set left_at = null, joined_at = now();
  return v_session;
end;
$$;

create function public.join_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_session public.sessions;
begin
  select s.* into v_session from public.sessions s where s.id = p_session_id for update;
  if v_session.id is null or not private.is_group_member(v_session.group_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_session.status <> 'active' then
    raise exception 'session_not_active' using errcode = '22023';
  end if;
  insert into public.session_participants (session_id, user_id) values (p_session_id, v_uid)
  on conflict (session_id, user_id) do update set left_at = null, joined_at = now()
    where public.session_participants.left_at is not null;
end;
$$;

-- Leave for yourself. If you were the last one in, the session ends.
create function public.leave_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  perform 1 from public.sessions where id = p_session_id for update;
  update public.session_participants set left_at = now()
  where session_id = p_session_id and user_id = v_uid and left_at is null;
end;
$$;

-- Owners/admins end a session for everyone.
create function public.end_session(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_group_id uuid;
begin
  select group_id into v_group_id from public.sessions where id = p_session_id for update;
  if v_group_id is null or coalesce(private.group_role(v_group_id), '') not in ('owner', 'admin') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform private.end_session(p_session_id, 'ended_by_admin', v_uid);
end;
$$;

-- Cancel a plan that hasn't started: its creator, or an owner/admin.
create function public.cancel_plan(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_session public.sessions;
  v_creator uuid;
begin
  select s.* into v_session from public.sessions s where s.id = p_session_id for update;
  if v_session.id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select created_by into v_creator from public.plans where id = v_session.plan_id;
  if not (v_creator = v_uid or coalesce(private.group_role(v_session.group_id), '') in ('owner', 'admin')) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_session.status = 'canceled' then
    return;
  end if;
  if v_session.status <> 'scheduled' then
    raise exception 'session_not_cancelable' using errcode = '22023';
  end if;
  update public.sessions set status = 'canceled' where id = p_session_id;
end;
$$;

revoke all on function
  public.create_plan(uuid, text, text, timestamptz, timestamptz),
  public.start_session(uuid),
  public.join_session(uuid),
  public.leave_session(uuid),
  public.end_session(uuid),
  public.cancel_plan(uuid)
from public, anon;

grant execute on function
  public.create_plan(uuid, text, text, timestamptz, timestamptz),
  public.start_session(uuid),
  public.join_session(uuid),
  public.leave_session(uuid),
  public.end_session(uuid),
  public.cancel_plan(uuid)
to authenticated;
