-- M3: location sharing during a session.
--
-- Rules (decided 2026-11-13):
-- * Sharing is opt-in per session and per person. Each participant has a sharing state:
--     off (default) | sharing | paused
--   The state lives on session_participants, so the group can see who is paused.
-- * Only the latest point per person per session is stored. No history: every update
--   overwrites the previous one.
-- * A location is readable only while ALL of these hold:
--     - the session is active,
--     - the sharer is an active participant whose state is 'sharing',
--     - the reader is an active participant of the same session (and still in the group).
--   You can always read your own point.
-- * Location rows are deleted when you pause, turn sharing off, leave the session, leave
--   the group, delete your account, or when the session ends. Nothing is kept afterwards.
-- * "Stop sharing with everyone" is one call that turns sharing off in every session.
-- * Clients never write tables directly; they call the functions at the bottom.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

alter table public.session_participants
  add column location_sharing text not null default 'off'
    check (location_sharing in ('off', 'sharing', 'paused')),
  add column location_sharing_changed_at timestamptz;

create table public.session_locations (
  session_id   uuid not null,
  user_id      uuid not null,
  latitude     double precision not null check (latitude between -90 and 90),
  longitude    double precision not null check (longitude between -180 and 180),
  accuracy_m   real check (accuracy_m is null or accuracy_m between 0 and 10000),
  recorded_at  timestamptz not null,
  updated_at   timestamptz not null default now(),
  primary key (session_id, user_id),
  foreign key (session_id, user_id)
    references public.session_participants (session_id, user_id) on delete cascade
);

create index session_locations_user_id on public.session_locations (user_id);

alter table public.session_locations enable row level security;
revoke all on public.session_locations from anon, authenticated;
grant select on public.session_locations to authenticated;

-- ---------------------------------------------------------------------------
-- Read policy
-- ---------------------------------------------------------------------------

-- Security definer so the policy doesn't recurse through other tables' RLS.
create function private.can_see_location(p_session_id uuid, p_owner_id uuid)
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
          and private.is_group_member(s.group_id)
      )
$$;

revoke all on function private.can_see_location(uuid, uuid) from public, anon;
grant execute on function private.can_see_location(uuid, uuid) to authenticated;

create policy "Participants see locations shared in their session"
  on public.session_locations for select to authenticated
  using (private.can_see_location(session_id, user_id));

-- ---------------------------------------------------------------------------
-- Cleanup
-- ---------------------------------------------------------------------------

-- Leaving a session (yourself, by leaving the group, or because it ended) turns your
-- sharing off and deletes your point.
create function private.participant_leaving()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.location_sharing := 'off';
  new.location_sharing_changed_at := now();
  delete from public.session_locations
  where session_id = new.session_id and user_id = new.user_id;
  return new;
end;
$$;

create trigger session_participants_leaving
  before update of left_at on public.session_participants
  for each row when (old.left_at is null and new.left_at is not null)
  execute function private.participant_leaving();

-- Session-end hook (from M2), now also deleting every location row for the session.
create or replace function private.on_session_ended(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.session_participants
  set left_at = coalesce(left_at, now())
  where session_id = p_session_id;

  update public.session_participants
  set location_sharing = 'off', location_sharing_changed_at = now()
  where session_id = p_session_id and location_sharing <> 'off';

  delete from public.session_locations where session_id = p_session_id;
end;
$$;

revoke all on function
  private.participant_leaving(),
  private.on_session_ended(uuid)
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

-- Set your sharing state for one session. Turning sharing on needs an active session
-- you're in. Pausing or turning off never fails for a session you can see, so "stop"
-- always works (it's a no-op if there's nothing to stop).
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
  if v_session.id is null or not private.is_group_member(v_session.group_id) then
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
    -- Not in the session (or it ended): already off, and no point is stored.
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

-- One tap: turn sharing off in every session and delete every point you have stored.
-- Returns how many sessions were changed.
create function public.stop_sharing_everywhere()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_count integer;
begin
  update public.session_participants
  set location_sharing = 'off', location_sharing_changed_at = now()
  where user_id = v_uid and location_sharing <> 'off';
  get diagnostics v_count = row_count;

  delete from public.session_locations where user_id = v_uid;
  return v_count;
end;
$$;

-- Store your latest point for a session where you're sharing. Points older than the one
-- already stored are ignored (returns false), so retries and out-of-order uploads after
-- a dropped connection can't move you backwards.
create function public.update_my_location(
  p_session_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m real,
  p_recorded_at timestamptz
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_rows integer;
begin
  if p_latitude is null or p_longitude is null or p_recorded_at is null
     or not (p_latitude between -90 and 90)
     or not (p_longitude between -180 and 180)
     or (p_accuracy_m is not null and not (p_accuracy_m between 0 and 10000))
     or p_recorded_at > now() + interval '1 minute'
     or p_recorded_at < now() - interval '15 minutes' then
    raise exception 'invalid_location' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.session_participants sp
    join public.sessions s on s.id = sp.session_id
    where sp.session_id = p_session_id
      and sp.user_id = v_uid
      and sp.left_at is null
      and sp.location_sharing = 'sharing'
      and s.status = 'active'
  ) then
    raise exception 'not_sharing' using errcode = '42501';
  end if;

  insert into public.session_locations
    (session_id, user_id, latitude, longitude, accuracy_m, recorded_at, updated_at)
  values (p_session_id, v_uid, p_latitude, p_longitude, p_accuracy_m, p_recorded_at, now())
  on conflict (session_id, user_id) do update
    set latitude = excluded.latitude,
        longitude = excluded.longitude,
        accuracy_m = excluded.accuracy_m,
        recorded_at = excluded.recorded_at,
        updated_at = excluded.updated_at
    where public.session_locations.recorded_at < excluded.recorded_at;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function
  public.set_location_sharing(uuid, text),
  public.stop_sharing_everywhere(),
  public.update_my_location(uuid, double precision, double precision, real, timestamptz)
from public, anon;

grant execute on function
  public.set_location_sharing(uuid, text),
  public.stop_sharing_everywhere(),
  public.update_my_location(uuid, double precision, double precision, real, timestamptz)
to authenticated;
