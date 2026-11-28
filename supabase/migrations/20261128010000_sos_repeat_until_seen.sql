-- SOS repeats until seen. iOS can't make a notification ring continuously or stay on
-- screen, so the server re-sends the SOS push every minute (up to 5 more times) to each
-- person in the night who hasn't seen it yet.
--
-- * "Seen" = opened the SOS in the app (ack_sos) or replied to it (respond_to_sos).
-- * Repeats are kind 'sos_repeat'. They share the SOS's collapse id, so each one replaces
--   the last on the lock screen instead of piling up, and they stay out of Activity (the
--   app lists only the kinds it knows).
-- * Server-side (cron), so it works with the app closed. Stops when the SOS closes.
-- * The sender sees who has seen it (sos_acks, readable like the SOS itself).

-- ---------------------------------------------------------------------------
-- Seen
-- ---------------------------------------------------------------------------

create table public.sos_acks (
  sos_id   uuid not null references public.sos_alerts (id) on delete cascade,
  user_id  uuid not null references auth.users (id) on delete cascade,
  acked_at timestamptz not null default now(),
  primary key (sos_id, user_id)
);

alter table public.sos_acks enable row level security;
revoke all on public.sos_acks from anon, authenticated;
grant select on public.sos_acks to authenticated;

create policy "See who has seen SOS alerts you can see"
  on public.sos_acks for select to authenticated
  using (private.can_see_sos(sos_id));

-- You opened someone's SOS. Safe to call every time the screen opens.
create function public.ack_sos(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_sos record;
begin
  select session_id, user_id into v_sos from public.sos_alerts where id = p_id;
  if not found or private.session_role(v_sos.session_id) is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_sos.user_id = v_uid then
    return; -- your own SOS: nothing to acknowledge
  end if;
  insert into public.sos_acks (sos_id, user_id) values (p_id, v_uid)
  on conflict do nothing;
  -- A repeat that hasn't gone out yet no longer needs to.
  delete from public.notifications
  where sos_id = p_id and recipient_id = v_uid and kind = 'sos_repeat'
    and delivered_at is null and push_request_id is null;
end;
$$;

revoke all on function public.ack_sos(uuid) from public, anon;
grant execute on function public.ack_sos(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Repeats
-- ---------------------------------------------------------------------------

alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'check_in_reminder', 'check_in_urgent', 'check_in_missed', 'check_in_ok',
    'sos', 'sos_response', 'sos_resolved', 'sos_repeat',
    'heading_home', 'got_home', 'home_reminder', 'home_overdue',
    'dd_leaving', 'dd_cancelled', 'dd_not_in_car', 'dd_left_behind'
  ));

-- Every minute: for each open SOS sent 1-5 minutes ago, queue repeat #N (N = whole
-- minutes since it was sent) for everyone still in the night who hasn't seen or replied.
-- Idempotent: one repeat per person per minute (unique recipient/subject/kind/due_at).
create function private.process_sos_repeats()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  -- An older repeat that never went out (push trouble) is replaced by the current one.
  delete from public.notifications n
  using public.sos_alerts a
  where n.kind = 'sos_repeat' and n.delivered_at is null and n.push_request_id is null
    and a.id = n.sos_id
    and (a.status <> 'active' or n.due_at < now() - interval '1 minute');

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at, sos_id)
  select sp.user_id, a.session_id, a.user_id, 'sos_repeat',
         a.created_at + make_interval(mins => m.n), a.id
  from public.sos_alerts a
  cross join lateral (select floor(extract(epoch from (now() - a.created_at)) / 60)::int as n) m
  join public.session_participants sp
    on sp.session_id = a.session_id and sp.left_at is null and sp.user_id <> a.user_id
  where a.status = 'active'
    and m.n between 1 and 5
    and not exists (select 1 from public.sos_acks k where k.sos_id = a.id and k.user_id = sp.user_id)
    and not exists (select 1 from public.sos_responses r where r.sos_id = a.id and r.user_id = sp.user_id)
  on conflict do nothing;
  get diagnostics v_count = row_count;

  if v_count > 0 then
    perform private.push_now();
  end if;
  return v_count;
end;
$$;

revoke all on function private.process_sos_repeats() from public, anon, authenticated;

select cron.schedule('process-sos-repeats', '* * * * *', $$select private.process_sos_repeats()$$);

-- ---------------------------------------------------------------------------
-- Push text: adds 'sos_repeat' (rest unchanged from 20261127000000_designated_drivers)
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
    select a.user_id, a.status, a.resolved_by, a.created_at into v_sos from public.sos_alerts a where a.id = v.sos_id;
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
    when 'sos_repeat' then
      -- Skip it if the SOS is over or they've seen it since it was queued.
      if v_sos.status <> 'active'
         or exists (select 1 from public.sos_acks k where k.sos_id = v.sos_id and k.user_id = v.recipient_id)
         or exists (select 1 from public.sos_responses r where r.sos_id = v.sos_id and r.user_id = v.recipient_id) then
        return null;
      end if;
      v_title := format('SOS from %s', v_sender);
      v_body := format('Still needs help. Sent %s min ago. Open %s to see where they are.',
                       greatest(1, floor(extract(epoch from (now() - v_sos.created_at)) / 60)::int), v.night);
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
