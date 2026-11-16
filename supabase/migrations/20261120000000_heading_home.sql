-- Heading home with an ETA (decided 2026-11-20, see docs/decisions.md).
--
-- * "I'm heading home" no longer leaves the night. You pick how (walking / Uber / Lyft /
--   a ride from someone) and about when you'll be home; the rest of the night gets a push:
--   "Clay is heading home · Walking · home by about 11:40 PM". You stay in the night (and
--   keep sharing, if you were) until you tap "I'm home", which tells the night and leaves.
-- * Check-in reminders pause while you're heading home; the ETA takes their place:
--     at the ETA            -> "Home yet?" to you
--     15 minutes after it   -> the rest of the night is told you're not home yet
--   Run by the server every minute (never the phone), idempotent like check-ins.
-- * "Not yet" (cancel) puts you back to normal and restarts your check-in timer.
-- * The ETA is a time only; nothing about where home is goes to anyone.

alter table public.session_participants
  add column heading_home_at timestamptz,
  add column home_eta timestamptz,
  add column home_travel text check (home_travel in ('walk', 'uber', 'lyft', 'ride')),
  -- 0 = on the way, 1 = reminded at the ETA, 2 = the night was told
  add column home_stage smallint not null default 0 check (home_stage between 0 and 2),
  add constraint heading_home_shape check (
    (heading_home_at is null) = (home_eta is null) and (heading_home_at is null) = (home_travel is null)
  ),
  drop constraint session_participants_left_reason_check,
  add constraint session_participants_left_reason_check
    check (left_reason in ('left', 'removed', 'ended', 'home'));

create index session_participants_home_eta
  on public.session_participants (home_eta) where home_eta is not null;

alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'check_in_reminder', 'check_in_urgent', 'check_in_missed', 'check_in_ok',
    'sos', 'sos_response', 'sos_resolved',
    'heading_home', 'got_home', 'home_reminder', 'home_overdue'
  ));

-- ---------------------------------------------------------------------------
-- Leaving: also clears heading-home, and keeps the "got home" push so it still goes out
-- (it's sent right as you leave). Extends the check-ins version.
-- ---------------------------------------------------------------------------
create or replace function private.participant_leaving()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.left_reason := coalesce(new.left_reason, 'left');
  new.location_sharing := 'off';
  new.location_sharing_changed_at := now();
  new.check_in_due_at := null;
  new.check_in_stage := 0;
  new.heading_home_at := null;
  new.home_eta := null;
  new.home_travel := null;
  new.home_stage := 0;
  delete from public.session_locations
  where session_id = new.session_id and user_id = new.user_id;
  delete from public.session_invite_codes
  where session_id = new.session_id and user_id = new.user_id;
  delete from public.notifications
  where session_id = new.session_id and delivered_at is null
    and (recipient_id = new.user_id or subject_id = new.user_id)
    and kind <> 'got_home';
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Push text for the new kinds (the rest is unchanged from the SOS version)
-- ---------------------------------------------------------------------------
create function private.travel_label(p_travel text)
returns text
language sql immutable
as $$
  select case p_travel
    when 'walk' then 'Walking'
    when 'uber' then 'Taking an Uber'
    when 'lyft' then 'Taking a Lyft'
    else 'Getting a ride'
  end
$$;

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
      v_body := format('%s · home by about %s', private.travel_label(v_travel), private.local_time(v.subject_id, v.due_at));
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
  end case;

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
-- The ETA ladder (pg_cron, every minute)
-- ---------------------------------------------------------------------------
create function private.process_heading_home()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_target smallint;
  v_count integer := 0;
begin
  for v_row in
    select sp.session_id, sp.user_id, sp.home_eta, sp.home_stage
    from public.session_participants sp
    join public.sessions s on s.id = sp.session_id and s.status = 'active'
    where sp.left_at is null and sp.home_eta is not null and sp.home_eta <= now() and sp.home_stage < 2
    for update of sp skip locked
  loop
    v_target := case when now() >= v_row.home_eta + interval '15 minutes' then 2 else 1 end;
    if v_target <= v_row.home_stage then
      continue;
    end if;
    update public.session_participants set home_stage = v_target
    where session_id = v_row.session_id and user_id = v_row.user_id;
    v_count := v_count + 1;

    insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
    values (v_row.user_id, v_row.session_id, v_row.user_id, 'home_reminder', v_row.home_eta)
    on conflict do nothing;

    if v_target = 2 then
      insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
      select other.user_id, v_row.session_id, v_row.user_id, 'home_overdue', v_row.home_eta
      from public.session_participants other
      where other.session_id = v_row.session_id and other.left_at is null and other.user_id <> v_row.user_id
      on conflict do nothing;
    end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function
  private.participant_leaving(),
  private.push_message(uuid),
  private.process_heading_home(),
  private.travel_label(text)
from public, anon, authenticated;

select cron.schedule('process-heading-home', '* * * * *', $$select private.process_heading_home()$$);

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

-- "I'm heading home": how, and about when (1 minute to 3 hours from now). Calling it again
-- updates the ETA and tells the night the new time. Returns the ETA.
create function public.start_heading_home(p_session_id uuid, p_travel text, p_eta timestamptz)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_old record;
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

  select home_eta, home_travel into v_old from public.session_participants
  where session_id = p_session_id and user_id = v_uid and left_at is null
  for update;
  if not found then
    raise exception 'not_in_night' using errcode = '42501';
  end if;

  update public.session_participants
  set heading_home_at = coalesce(heading_home_at, now()),
      home_eta = date_trunc('minute', p_eta),
      home_travel = p_travel,
      home_stage = 0,
      -- The ETA takes over from check-ins until you're home (or cancel).
      check_in_due_at = null,
      check_in_stage = 0
  where session_id = p_session_id and user_id = v_uid;

  -- Old pushes about you that haven't gone out are replaced by this one.
  delete from public.notifications
  where session_id = p_session_id and subject_id = v_uid and delivered_at is null
    and kind in ('heading_home', 'home_reminder', 'home_overdue',
                 'check_in_reminder', 'check_in_urgent', 'check_in_missed');

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
  select other.user_id, p_session_id, v_uid, 'heading_home', date_trunc('minute', p_eta)
  from public.session_participants other
  where other.session_id = p_session_id and other.left_at is null and other.user_id <> v_uid
  on conflict do nothing;

  perform private.push_now();
  return date_trunc('minute', p_eta);
end;
$$;

-- "Not yet": back to normal, check-in timer restarts.
create function public.cancel_heading_home(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_minutes integer;
begin
  select check_in_interval_minutes into v_minutes from public.sessions where id = p_session_id;
  update public.session_participants
  set heading_home_at = null, home_eta = null, home_travel = null, home_stage = 0,
      check_in_stage = 0,
      check_in_due_at = case when check_ins_enabled then now() + make_interval(mins => coalesce(v_minutes, 45)) end
  where session_id = p_session_id and user_id = v_uid and left_at is null and heading_home_at is not null;
  delete from public.notifications
  where session_id = p_session_id and subject_id = v_uid and delivered_at is null
    and kind in ('heading_home', 'home_reminder', 'home_overdue');
end;
$$;

-- "I'm home": tells the night, then leaves it (sharing stops, like any leave).
create function public.arrived_home(p_session_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  perform 1 from public.sessions where id = p_session_id for update;
  if not exists (
    select 1 from public.session_participants
    where session_id = p_session_id and user_id = v_uid and left_at is null
  ) then
    return; -- already out (a retry)
  end if;

  delete from public.notifications
  where session_id = p_session_id and subject_id = v_uid and delivered_at is null
    and kind in ('heading_home', 'home_reminder', 'home_overdue');

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
  select other.user_id, p_session_id, v_uid, 'got_home', now()
  from public.session_participants other
  where other.session_id = p_session_id and other.left_at is null and other.user_id <> v_uid
  on conflict do nothing;

  perform private.push_now();

  update public.session_participants set left_at = now(), left_reason = 'home'
  where session_id = p_session_id and user_id = v_uid and left_at is null;
end;
$$;

revoke all on function
  public.start_heading_home(uuid, text, timestamptz),
  public.cancel_heading_home(uuid),
  public.arrived_home(uuid)
from public, anon;

grant execute on function
  public.start_heading_home(uuid, text, timestamptz),
  public.cancel_heading_home(uuid),
  public.arrived_home(uuid)
to authenticated;
