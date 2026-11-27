-- Designated drivers (MVP feature 7, decided 2026-11-26; see docs/decisions.md).
--
-- * Anyone in a night can offer to drive, with a number of seats. Others claim a seat, or
--   the driver adds them. One car per rider per night; a driver isn't also a rider.
-- * "Leaving soon" (driver): riders who aren't in yet get a push to tap "I'm in the car".
--   The rider taps it, or the driver marks them in (phones die).
-- * Nobody left behind: 10 minutes after "Leaving soon", anyone still not in the car is
--   reported to the driver and the rest of the night (server, every minute). Starting to
--   drive with someone not in the car needs an explicit "leave without them", and then
--   that rider and the night are told.
-- * "Start driving": the driver and everyone in the car switch to heading home ("Riding
--   with Maya", the driver's ETA). From there the existing ETA ladder takes over: "Home
--   yet?", then the night is told if someone isn't home. The driver never needs to touch
--   their phone while driving.
-- * The app never says who is OK to drive; "designated driver" is a volunteer label.
-- * No new location data. Everything here is deleted when the night ends or is canceled.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.session_drivers (
  session_id  uuid not null references public.sessions (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  seats       smallint not null check (seats between 1 and 7),
  status      text not null default 'offering' check (status in ('offering', 'leaving', 'driving')),
  leaving_at  timestamptz,
  driving_at  timestamptz,
  created_at  timestamptz not null default now(),
  primary key (session_id, user_id),
  check ((status = 'leaving') <= (leaving_at is not null)),
  check ((status = 'driving') = (driving_at is not null))
);

create table public.session_riders (
  session_id      uuid not null,
  rider_id        uuid not null references auth.users (id) on delete cascade,
  driver_id       uuid not null,
  in_car_at       timestamptz,
  -- Who tapped "in the car": the rider, or their driver.
  marked_by       uuid references auth.users (id) on delete set null,
  -- 0 = fine, 1 = the night was told they weren't in the car 10 minutes after "Leaving soon".
  pickup_stage    smallint not null default 0 check (pickup_stage between 0 and 1),
  -- The driver left without them. Kept (not deleted) so alerts can say whose car; frees the seat.
  left_behind_at  timestamptz,
  created_at      timestamptz not null default now(),
  primary key (session_id, rider_id),
  foreign key (session_id, driver_id) references public.session_drivers (session_id, user_id) on delete cascade,
  check (rider_id <> driver_id),
  check (in_car_at is null or left_behind_at is null)
);

create index session_riders_driver on public.session_riders (session_id, driver_id);

-- Read: people in the night (now). Writes: only through the functions below.
alter table public.session_drivers enable row level security;
alter table public.session_riders enable row level security;
revoke all on public.session_drivers, public.session_riders from anon, authenticated;
grant select on public.session_drivers, public.session_riders to authenticated;

create policy "See drivers in your night"
  on public.session_drivers for select to authenticated
  using (private.session_role(session_id) is not null);

create policy "See riders in your night"
  on public.session_riders for select to authenticated
  using (private.session_role(session_id) is not null);

alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'check_in_reminder', 'check_in_urgent', 'check_in_missed', 'check_in_ok',
    'sos', 'sos_response', 'sos_resolved',
    'heading_home', 'got_home', 'home_reminder', 'home_overdue',
    'dd_leaving', 'dd_cancelled', 'dd_not_in_car', 'dd_left_behind'
  ));

-- ---------------------------------------------------------------------------
-- Push text: adds the driver kinds and "Riding with Maya" (rest unchanged)
-- ---------------------------------------------------------------------------
create or replace function private.push_message(p_notification_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v record;
  v_title text;
  v_body text;
  v_left integer;
  v_level text := 'active';
  v_collapse text;
  v_sender text;
  v_response text;
  v_sos record;
  v_travel text;
  v_driver text;
  v_mine boolean;
begin
  select n.kind, n.due_at, n.session_id, n.subject_id, n.recipient_id, n.sos_id, p.title as night,
         coalesce(pr.display_name, 'Someone') as name
  into v
  from public.notifications n
  join public.sessions s on s.id = n.session_id
  join public.plans p on p.id = s.plan_id
  left join public.profiles pr on pr.id = n.subject_id
  where n.id = p_notification_id;
  if not found then
    return null;
  end if;

  if v.sos_id is not null then
    select a.user_id, a.status, a.resolved_by into v_sos from public.sos_alerts a where a.id = v.sos_id;
    if not found then
      return null;
    end if;
    select coalesce(display_name, 'Someone') into v_sender from public.profiles where id = v_sos.user_id;
    v_sender := coalesce(v_sender, 'Someone');
    v_level := 'time-sensitive';
    v_collapse := format('sos:%s', v.sos_id);
  end if;

  if v.kind in ('heading_home', 'got_home', 'home_reminder', 'home_overdue') then
    select home_travel into v_travel from public.session_participants
    where session_id = v.session_id and user_id = v.subject_id;
    -- "Clay got home" replaces "Clay is heading home" / "isn't home yet".
    v_collapse := format('home:%s:%s', v.session_id, v.subject_id);
  end if;

  case v.kind
    when 'check_in_reminder' then
      v_title := 'Time to check in';
      v_body := format('Tap to let %s know you’re OK.', v.night);
    when 'check_in_urgent' then
      v_title := 'You missed a check-in';
      v_left := ceil(extract(epoch from (v.due_at + interval '10 minutes' - now())) / 60);
      v_body := case
        when v_left > 0 then format('Your night will be told in %s min unless you check in.', v_left)
        else 'Your night has been told. Check in to let them know you’re OK.'
      end;
      v_level := 'time-sensitive';
    when 'check_in_missed' then
      v_title := format('%s missed a check-in', v.name);
      v_body := format('Open %s to check on them.', v.night);
      v_level := 'time-sensitive';
    when 'check_in_ok' then
      v_title := format('%s is OK', v.name);
      v_body := format('They checked in for %s.', v.night);
    when 'sos' then
      v_title := format('SOS from %s', v_sender);
      v_body := format('%s needs help. Open %s to see where they are and reply.', v_sender, v.night);
    when 'sos_response' then
      select response into v_response from public.sos_responses
      where sos_id = v.sos_id and user_id = v.subject_id;
      if v_response is null then
        return null;
      end if;
      v_title := case v_response
        when 'on_my_way' then format('%s is on the way', v.name)
        when 'calling' then format('%s is calling %s', v.name,
                                   case when v.recipient_id = v_sos.user_id then 'you' else v_sender end)
        else format('%s called 911', v.name)
      end;
      v_body := case when v.recipient_id = v_sos.user_id
        then 'Open the app to see who’s responded.'
        else format('About %s’s SOS.', v_sender) end;
      v_collapse := format('sos:%s:%s', v.sos_id, v.subject_id);
    when 'sos_resolved' then
      v_title := case
        when v_sos.status = 'false_alarm' then format('%s’s SOS was a false alarm', v_sender)
        when v.recipient_id = v_sos.user_id then 'Your SOS is resolved'
        else format('%s is safe', v_sender)
      end;
      v_body := case
        when v_sos.resolved_by = v_sos.user_id then 'They marked it themselves.'
        else format('%s marked it resolved.', v.name)
      end;
    when 'heading_home' then
      if v_travel is null then
        return null; -- they cancelled or already got home
      end if;
      v_title := format('%s is heading home', v.name);
      select coalesce(pr.display_name, 'someone') into v_driver
      from public.session_riders r
      join public.session_drivers d on d.session_id = r.session_id and d.user_id = r.driver_id and d.status = 'driving'
      left join public.profiles pr on pr.id = r.driver_id
      where r.session_id = v.session_id and r.rider_id = v.subject_id and r.in_car_at is not null;
      v_body := case
        when v_driver is not null then format('Riding with %s · home by about %s', v_driver, private.local_time(v.subject_id, v.due_at))
        else format('%s · home by about %s', private.travel_label(v_travel), private.local_time(v.subject_id, v.due_at))
      end;
    when 'got_home' then
      v_title := format('%s got home', v.name);
      v_body := format('They left %s.', v.night);
    when 'home_reminder' then
      v_title := 'Home yet?';
      v_body := 'Tap “I’m home” so your night knows you made it.';
    when 'home_overdue' then
      v_title := format('%s isn’t home yet', v.name);
      v_body := format('They expected to be home by %s. Check on them.', private.local_time(v.subject_id, v.due_at));
      v_level := 'time-sensitive';
    -- Designated driver. Subject: the driver (leaving, cancelled) or the rider (not in car, left behind).
    when 'dd_leaving' then
      v_title := format('%s is leaving soon', v.name);
      v_body := 'Tap “I’m in the car” when you get in.';
      v_level := 'time-sensitive';
    when 'dd_cancelled' then
      v_title := format('%s can’t drive anymore', v.name);
      v_body := 'Find another ride home.';
      v_level := 'time-sensitive';
    when 'dd_not_in_car' then
      select coalesce(pr.display_name, 'the driver'), r.driver_id = v.recipient_id into v_driver, v_mine
      from public.session_riders r left join public.profiles pr on pr.id = r.driver_id
      where r.session_id = v.session_id and r.rider_id = v.subject_id;
      if v_driver is null then
        return null; -- no longer riding
      end if;
      v_title := case when v_mine then format('%s isn’t in your car yet', v.name)
                      else format('%s isn’t in %s’s car yet', v.name, v_driver) end;
      v_body := 'Check they have a way home.';
      v_level := 'time-sensitive';
    when 'dd_left_behind' then
      select coalesce(pr.display_name, 'Your driver') into v_driver
      from public.session_riders r left join public.profiles pr on pr.id = r.driver_id
      where r.session_id = v.session_id and r.rider_id = v.subject_id;
      v_driver := coalesce(v_driver, 'Your driver');
      if v.recipient_id = v.subject_id then
        v_title := format('%s left without you', v_driver);
        v_body := 'Find another way home. Your night was told.';
      else
        v_title := format('%s isn’t in %s’s car', v.name, v_driver);
        v_body := 'Make sure they have a way home.';
      end if;
      v_level := 'time-sensitive';
  end case;

  if v.kind like 'dd_%' then
    v_collapse := format('dd:%s:%s', v.session_id, v.subject_id);
  end if;

  if v_collapse is null then
    -- Your louder reminder replaces the first; "is OK" replaces "missed a check-in".
    v_collapse := case when v.kind in ('check_in_reminder', 'check_in_urgent')
                       then format('checkin:%s:self', v.session_id)
                       else format('checkin:%s:%s', v.session_id, v.subject_id) end;
  end if;

  return jsonb_build_object(
    'title', v_title,
    'body', v_body,
    'data', jsonb_strip_nulls(jsonb_build_object('sessionId', v.session_id, 'kind', v.kind, 'sosId', v.sos_id)),
    'sound', 'default',
    'priority', 'high',
    'ttl', 3600,
    'interruptionLevel', v_level,
    'collapseId', v_collapse
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Heading home, shared by "I'm heading home" and "Start driving"
-- ---------------------------------------------------------------------------

-- Same steps as start_heading_home (20261120000000), for any person in the night.
-- Callers validate travel, ETA and that the night is live.
create function private.begin_heading_home(p_session_id uuid, p_user_id uuid, p_travel text, p_eta timestamptz)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_eta timestamptz := date_trunc('minute', p_eta);
begin
  perform 1 from public.session_participants
  where session_id = p_session_id and user_id = p_user_id and left_at is null
  for update;
  if not found then
    raise exception 'not_in_night' using errcode = '42501';
  end if;

  update public.session_participants
  set heading_home_at = coalesce(heading_home_at, now()),
      home_eta = v_eta,
      home_travel = p_travel,
      home_stage = 0,
      -- The ETA takes over from check-ins until you're home (or cancel).
      check_in_due_at = null,
      check_in_stage = 0
  where session_id = p_session_id and user_id = p_user_id;

  -- Old pushes about you that haven't gone out are replaced by this one.
  delete from public.notifications
  where session_id = p_session_id and subject_id = p_user_id and delivered_at is null
    and kind in ('heading_home', 'home_reminder', 'home_overdue',
                 'check_in_reminder', 'check_in_urgent', 'check_in_missed');

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
  select other.user_id, p_session_id, p_user_id, 'heading_home', v_eta
  from public.session_participants other
  where other.session_id = p_session_id and other.left_at is null and other.user_id <> p_user_id
  on conflict do nothing;
  return v_eta;
end;
$$;

create or replace function public.start_heading_home(p_session_id uuid, p_travel text, p_eta timestamptz)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_eta timestamptz;
begin
  if p_travel is null or p_travel not in ('walk', 'uber', 'lyft', 'ride') then
    raise exception 'invalid_travel' using errcode = '22023';
  end if;
  if p_eta is null or p_eta < now() + interval '1 minute' or p_eta > now() + interval '3 hours' then
    raise exception 'invalid_eta' using errcode = '22023';
  end if;
  if not exists (select 1 from public.sessions where id = p_session_id and status = 'active') then
    raise exception 'session_not_active' using errcode = '22023';
  end if;
  v_eta := private.begin_heading_home(p_session_id, v_uid, p_travel, p_eta);
  perform private.push_now();
  return v_eta;
end;
$$;

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------

-- Seats taken in a driver's car (left-behind riders don't count).
create function private.seats_taken(p_session_id uuid, p_driver_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.session_riders
  where session_id = p_session_id and driver_id = p_driver_id and left_behind_at is null
$$;

create function private.in_night(p_session_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.session_participants
    where session_id = p_session_id and user_id = p_user_id and left_at is null
  )
$$;

-- Tell a driver's riders (still in the car's list) that the driver can't drive anymore.
create function private.tell_riders_cancelled(p_session_id uuid, p_driver_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
  select r.rider_id, p_session_id, p_driver_id, 'dd_cancelled', now()
  from public.session_riders r
  where r.session_id = p_session_id and r.driver_id = p_driver_id and r.left_behind_at is null
  on conflict do nothing
$$;

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

-- "I'll drive" (or change your seat count). Planned or live nights.
create function public.offer_to_drive(p_session_id uuid, p_seats integer)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
begin
  if p_seats is null or p_seats not between 1 and 7 then
    raise exception 'invalid_seats' using errcode = '22023';
  end if;
  if not private.in_night(p_session_id, v_uid) then
    raise exception 'not_in_night' using errcode = '42501';
  end if;
  if not exists (select 1 from public.sessions where id = p_session_id and status in ('scheduled', 'active')) then
    raise exception 'session_closed' using errcode = '22023';
  end if;
  if exists (select 1 from public.session_riders
             where session_id = p_session_id and rider_id = v_uid and left_behind_at is null) then
    raise exception 'already_riding' using errcode = '22023';
  end if;

  select status into v_status from public.session_drivers
  where session_id = p_session_id and user_id = v_uid for update;
  if v_status = 'driving' then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  if p_seats < private.seats_taken(p_session_id, v_uid) then
    raise exception 'too_few_seats' using errcode = '22023';
  end if;

  insert into public.session_drivers (session_id, user_id, seats)
  values (p_session_id, v_uid, p_seats)
  on conflict (session_id, user_id) do update set seats = excluded.seats;
end;
$$;

-- Step down as a driver (yourself), or a host/co-host removes a driver. Not once driving.
create function public.stop_driving(p_session_id uuid, p_driver_id uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_driver uuid := coalesce(p_driver_id, v_uid);
  v_status text;
begin
  if v_driver <> v_uid and not private.is_manager(p_session_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select status into v_status from public.session_drivers
  where session_id = p_session_id and user_id = v_driver for update;
  if not found then
    return; -- already not driving
  end if;
  if v_status = 'driving' then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  perform private.tell_riders_cancelled(p_session_id, v_driver);
  delete from public.session_drivers where session_id = p_session_id and user_id = v_driver;
  perform private.push_now();
end;
$$;

-- Take a seat (or switch cars). Not with a car that's already driving.
create function public.ride_with(p_session_id uuid, p_driver_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_driver record;
begin
  if not private.in_night(p_session_id, v_uid) then
    raise exception 'not_in_night' using errcode = '42501';
  end if;
  if p_driver_id = v_uid or exists (select 1 from public.session_drivers
                                    where session_id = p_session_id and user_id = v_uid) then
    raise exception 'you_are_driving' using errcode = '22023';
  end if;
  select status, seats into v_driver from public.session_drivers
  where session_id = p_session_id and user_id = p_driver_id for update;
  if not found then
    raise exception 'not_a_driver' using errcode = '22023';
  end if;
  if v_driver.status = 'driving' then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  -- Already in a car that's on its way: you're heading home, nothing to switch.
  if exists (select 1 from public.session_riders r
             join public.session_drivers d on d.session_id = r.session_id and d.user_id = r.driver_id
             where r.session_id = p_session_id and r.rider_id = v_uid
               and r.left_behind_at is null and d.status = 'driving') then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  if private.seats_taken(p_session_id, p_driver_id)
     - (select count(*)::int from public.session_riders
        where session_id = p_session_id and rider_id = v_uid and driver_id = p_driver_id
          and left_behind_at is null) >= v_driver.seats then
    raise exception 'car_full' using errcode = '22023';
  end if;

  insert into public.session_riders (session_id, rider_id, driver_id)
  values (p_session_id, v_uid, p_driver_id)
  on conflict (session_id, rider_id) do update
    set driver_id = excluded.driver_id, in_car_at = null, marked_by = null,
        pickup_stage = 0, left_behind_at = null, created_at = now();
end;
$$;

-- Give up your seat. Not once the car is on its way.
create function public.leave_ride(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if exists (select 1 from public.session_riders r
             join public.session_drivers d on d.session_id = r.session_id and d.user_id = r.driver_id
             where r.session_id = p_session_id and r.rider_id = v_uid
               and r.left_behind_at is null and d.status = 'driving') then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  delete from public.session_riders where session_id = p_session_id and rider_id = v_uid;
end;
$$;

-- Driver adds someone to their car (the rider may not be in shape to do it).
create function public.add_rider(p_session_id uuid, p_rider_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_driver record;
begin
  select status, seats into v_driver from public.session_drivers
  where session_id = p_session_id and user_id = v_uid for update;
  if not found then
    raise exception 'not_a_driver' using errcode = '42501';
  end if;
  if v_driver.status = 'driving' then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  if p_rider_id = v_uid or not private.in_night(p_session_id, p_rider_id) then
    raise exception 'not_in_night' using errcode = '22023';
  end if;
  if exists (select 1 from public.session_drivers where session_id = p_session_id and user_id = p_rider_id) then
    raise exception 'rider_is_driving' using errcode = '22023';
  end if;
  if exists (select 1 from public.session_riders
             where session_id = p_session_id and rider_id = p_rider_id
               and left_behind_at is null and driver_id <> v_uid) then
    raise exception 'riding_with_someone_else' using errcode = '22023';
  end if;
  if exists (select 1 from public.session_riders
             where session_id = p_session_id and rider_id = p_rider_id
               and left_behind_at is null and driver_id = v_uid) then
    return; -- already in your car
  end if;
  if private.seats_taken(p_session_id, v_uid) >= v_driver.seats then
    raise exception 'car_full' using errcode = '22023';
  end if;

  insert into public.session_riders (session_id, rider_id, driver_id)
  values (p_session_id, p_rider_id, v_uid)
  on conflict (session_id, rider_id) do update
    set driver_id = excluded.driver_id, in_car_at = null, marked_by = null,
        pickup_stage = 0, left_behind_at = null, created_at = now();
end;
$$;

-- Driver takes someone out of their car (before driving).
create function public.remove_rider(p_session_id uuid, p_rider_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
begin
  select status into v_status from public.session_drivers
  where session_id = p_session_id and user_id = v_uid;
  if not found then
    raise exception 'not_a_driver' using errcode = '42501';
  end if;
  if v_status = 'driving' then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  delete from public.session_riders
  where session_id = p_session_id and rider_id = p_rider_id and driver_id = v_uid;
end;
$$;

-- "Leaving soon": riders who aren't in yet are asked to tap "I'm in the car". Live nights only.
create function public.leaving_soon(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
  v_at timestamptz := now();
begin
  if not exists (select 1 from public.sessions where id = p_session_id and status = 'active') then
    raise exception 'session_not_active' using errcode = '22023';
  end if;
  select status into v_status from public.session_drivers
  where session_id = p_session_id and user_id = v_uid for update;
  if not found then
    raise exception 'not_a_driver' using errcode = '42501';
  end if;
  if v_status = 'driving' then
    raise exception 'already_driving' using errcode = '22023';
  end if;
  if v_status = 'leaving' then
    return; -- already said so; don't push twice
  end if;

  update public.session_drivers set status = 'leaving', leaving_at = v_at
  where session_id = p_session_id and user_id = v_uid;

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
  select r.rider_id, p_session_id, v_uid, 'dd_leaving', v_at
  from public.session_riders r
  where r.session_id = p_session_id and r.driver_id = v_uid
    and r.in_car_at is null and r.left_behind_at is null
  on conflict do nothing;
  perform private.push_now();
end;
$$;

-- "I'm in the car": the rider, or their driver for them.
create function public.in_the_car(p_session_id uuid, p_rider_id uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_rider uuid := coalesce(p_rider_id, v_uid);
  v_row record;
begin
  select r.driver_id, r.in_car_at, d.status into v_row
  from public.session_riders r
  join public.session_drivers d on d.session_id = r.session_id and d.user_id = r.driver_id
  where r.session_id = p_session_id and r.rider_id = v_rider and r.left_behind_at is null
  for update of r;
  if not found then
    raise exception 'not_riding' using errcode = '22023';
  end if;
  if v_rider <> v_uid and v_row.driver_id <> v_uid then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_row.status = 'driving' or v_row.in_car_at is not null then
    return; -- already in
  end if;

  update public.session_riders set in_car_at = now(), marked_by = v_uid
  where session_id = p_session_id and rider_id = v_rider;

  -- Pickup alerts that haven't gone out are moot now. ("Leaving soon" is addressed to the
  -- rider; "not in the car" is about them.)
  delete from public.notifications
  where session_id = p_session_id and delivered_at is null
    and ((kind = 'dd_leaving' and recipient_id = v_rider) or (kind = 'dd_not_in_car' and subject_id = v_rider));
end;
$$;

-- "Start driving": everyone in the car (and the driver) heads home with the driver's ETA.
-- Riders who aren't in the car block this unless p_leave_behind is true; then they and the
-- night are told. Returns the ETA.
create function public.start_driving(p_session_id uuid, p_eta timestamptz, p_leave_behind boolean default false)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
  v_rider uuid;
  v_eta timestamptz;
begin
  if p_eta is null or p_eta < now() + interval '1 minute' or p_eta > now() + interval '3 hours' then
    raise exception 'invalid_eta' using errcode = '22023';
  end if;
  if not exists (select 1 from public.sessions where id = p_session_id and status = 'active') then
    raise exception 'session_not_active' using errcode = '22023';
  end if;
  select status into v_status from public.session_drivers
  where session_id = p_session_id and user_id = v_uid for update;
  if not found then
    raise exception 'not_a_driver' using errcode = '42501';
  end if;
  if v_status = 'driving' then
    raise exception 'already_driving' using errcode = '22023';
  end if;

  if exists (select 1 from public.session_riders
             where session_id = p_session_id and driver_id = v_uid
               and in_car_at is null and left_behind_at is null) then
    if not coalesce(p_leave_behind, false) then
      raise exception 'riders_not_in_car' using errcode = '22023';
    end if;
    -- Left behind: the rider and everyone else (not the driver, who chose this) are told.
    for v_rider in
      update public.session_riders set left_behind_at = now()
      where session_id = p_session_id and driver_id = v_uid
        and in_car_at is null and left_behind_at is null
      returning rider_id
    loop
      insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
      select p.user_id, p_session_id, v_rider, 'dd_left_behind', now()
      from public.session_participants p
      where p.session_id = p_session_id and p.left_at is null and p.user_id <> v_uid
      on conflict do nothing;
      delete from public.notifications
      where session_id = p_session_id and delivered_at is null
        and ((kind = 'dd_leaving' and recipient_id = v_rider) or (kind = 'dd_not_in_car' and subject_id = v_rider));
    end loop;
  end if;

  update public.session_drivers set status = 'driving', driving_at = now()
  where session_id = p_session_id and user_id = v_uid;

  for v_rider in
    select rider_id from public.session_riders
    where session_id = p_session_id and driver_id = v_uid and in_car_at is not null
  loop
    perform private.begin_heading_home(p_session_id, v_rider, 'ride', p_eta);
  end loop;
  v_eta := private.begin_heading_home(p_session_id, v_uid, 'ride', p_eta);
  perform private.push_now();
  return v_eta;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pickup ladder (pg_cron, every minute): not in the car 10 minutes after "Leaving soon"
-- ---------------------------------------------------------------------------
create function private.process_dd_pickups()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_count integer := 0;
begin
  for v_row in
    select r.session_id, r.rider_id, r.driver_id, d.leaving_at
    from public.session_riders r
    join public.session_drivers d on d.session_id = r.session_id and d.user_id = r.driver_id
    join public.sessions s on s.id = r.session_id and s.status = 'active'
    where d.status = 'leaving' and d.leaving_at <= now() - interval '10 minutes'
      and r.in_car_at is null and r.left_behind_at is null and r.pickup_stage = 0
    for update of r skip locked
  loop
    update public.session_riders set pickup_stage = 1
    where session_id = v_row.session_id and rider_id = v_row.rider_id;
    v_count := v_count + 1;
    -- The driver and the rest of the night (the rider already got "leaving soon").
    insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
    select p.user_id, v_row.session_id, v_row.rider_id, 'dd_not_in_car', v_row.leaving_at
    from public.session_participants p
    where p.session_id = v_row.session_id and p.left_at is null and p.user_id <> v_row.rider_id
    on conflict do nothing;
  end loop;
  return v_count;
end;
$$;

select cron.schedule('process-dd-pickups', '* * * * *', $$select private.process_dd_pickups()$$);

-- ---------------------------------------------------------------------------
-- Cleanup
-- ---------------------------------------------------------------------------

-- Leaving a night: your seat goes; if you were a driver who hadn't left yet, your riders
-- are told you can't drive anymore. (Once driving, riders are already heading home.)
create function private.dd_participant_left()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
begin
  delete from public.session_riders where session_id = new.session_id and rider_id = new.user_id;
  select status into v_status from public.session_drivers
  where session_id = new.session_id and user_id = new.user_id;
  if found then
    if v_status <> 'driving'
       and exists (select 1 from public.sessions where id = new.session_id and status in ('scheduled', 'active')) then
      perform private.tell_riders_cancelled(new.session_id, new.user_id);
    end if;
    delete from public.session_drivers where session_id = new.session_id and user_id = new.user_id;
  end if;
  return null;
end;
$$;

create trigger session_participants_dd_left
  after update of left_at on public.session_participants
  for each row when (old.left_at is null and new.left_at is not null)
  execute function private.dd_participant_left();

-- A night that ends or is canceled: all its cars go (riders cascade).
create function private.dd_session_closed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.session_drivers where session_id = new.id;
  return null;
end;
$$;

create trigger sessions_dd_closed
  after update of status on public.sessions
  for each row when (new.status in ('ended', 'canceled') and old.status is distinct from new.status)
  execute function private.dd_session_closed();

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
revoke all on function
  private.push_message(uuid),
  private.begin_heading_home(uuid, uuid, text, timestamptz),
  private.seats_taken(uuid, uuid),
  private.in_night(uuid, uuid),
  private.tell_riders_cancelled(uuid, uuid),
  private.process_dd_pickups(),
  private.dd_participant_left(),
  private.dd_session_closed()
from public, anon, authenticated;

revoke all on function
  public.start_heading_home(uuid, text, timestamptz),
  public.offer_to_drive(uuid, integer),
  public.stop_driving(uuid, uuid),
  public.ride_with(uuid, uuid),
  public.leave_ride(uuid),
  public.add_rider(uuid, uuid),
  public.remove_rider(uuid, uuid),
  public.leaving_soon(uuid),
  public.in_the_car(uuid, uuid),
  public.start_driving(uuid, timestamptz, boolean)
from public, anon;

grant execute on function
  public.start_heading_home(uuid, text, timestamptz),
  public.offer_to_drive(uuid, integer),
  public.stop_driving(uuid, uuid),
  public.ride_with(uuid, uuid),
  public.leave_ride(uuid),
  public.add_rider(uuid, uuid),
  public.remove_rider(uuid, uuid),
  public.leaving_soon(uuid),
  public.in_the_car(uuid, uuid),
  public.start_driving(uuid, timestamptz, boolean)
to authenticated;
