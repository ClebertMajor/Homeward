-- Designated drivers: two gaps found in review (2026-11-27).
--
-- 1. A rider the driver takes out of their car is now told ("You're no longer in Maya's
--    car. Find another ride home."), so nobody thinks they still have a ride. New push kind
--    dd_removed (subject: the driver). Skipped if the driver puts them back before it sends.
-- 2. "Start driving" with someone not in the car now needs "Leaving soon" first, so a rider
--    is never left behind without the push asking them to get in. A driver whose riders are
--    all in (or who has none) can still start driving straight away.
--
-- push_message and start_driving are copied from 20261127000000_designated_drivers.sql;
-- only the parts marked above changed.

alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'check_in_reminder', 'check_in_urgent', 'check_in_missed', 'check_in_ok',
    'sos', 'sos_response', 'sos_resolved',
    'heading_home', 'got_home', 'home_reminder', 'home_overdue',
    'dd_leaving', 'dd_cancelled', 'dd_not_in_car', 'dd_left_behind', 'dd_removed'
  ));

-- ---------------------------------------------------------------------------
-- Push text: adds dd_removed (rest unchanged)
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
    -- Designated driver. Subject: the driver (leaving, cancelled, removed) or the rider (not in car, left behind).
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
    when 'dd_removed' then
      -- Subject: the driver. Skip if they've put the rider back in their car since.
      if exists (select 1 from public.session_riders
                 where session_id = v.session_id and rider_id = v.recipient_id
                   and driver_id = v.subject_id and left_behind_at is null) then
        return null;
      end if;
      v_title := format('You’re no longer in %s’s car', v.name);
      v_body := 'Find another ride home.';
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
-- Driver takes someone out of their car (before driving). The rider is told.
-- ---------------------------------------------------------------------------
create or replace function public.remove_rider(p_session_id uuid, p_rider_id uuid)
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
  if not found then
    return; -- not in your car
  end if;

  -- A "leaving soon" that hasn't gone out is moot; "no longer in the car" replaces it.
  delete from public.notifications
  where session_id = p_session_id and recipient_id = p_rider_id and subject_id = v_uid
    and kind = 'dd_leaving' and delivered_at is null;
  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
  values (p_rider_id, p_session_id, v_uid, 'dd_removed', now())
  on conflict do nothing;
  perform private.push_now();
end;
$$;

-- ---------------------------------------------------------------------------
-- "Start driving": needs "Leaving soon" first if anyone isn't in the car
-- ---------------------------------------------------------------------------
create or replace function public.start_driving(p_session_id uuid, p_eta timestamptz, p_leave_behind boolean default false)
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
    -- Nobody is left behind without first getting the "leaving soon" push.
    if v_status <> 'leaving' then
      raise exception 'say_leaving_first' using errcode = '22023';
    end if;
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

-- create or replace keeps existing grants; restate them so this file stands on its own.
revoke all on function private.push_message(uuid) from public, anon, authenticated;
revoke all on function
  public.remove_rider(uuid, uuid),
  public.start_driving(uuid, timestamptz, boolean)
from public, anon;
grant execute on function
  public.remove_rider(uuid, uuid),
  public.start_driving(uuid, timestamptz, boolean)
to authenticated;
