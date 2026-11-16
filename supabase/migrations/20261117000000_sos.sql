-- M6 step 1: SOS to the night out (decided 2026-11-17, see docs/decisions.md).
--
-- Rules:
-- * Hold to arm + the 5-second cancel window happen on the phone; nothing reaches the
--   server until the window is over, so a cancelled SOS sends nothing.
-- * send_sos is idempotent: the phone makes the SOS id and retries with the same id until
--   it gets through (bad signal). One open SOS per person per night; a second press
--   returns the open one.
-- * Payload: who, location (if the phone has one), battery, time. Pressing SOS shares your
--   location with the people in that night, even if you weren't sharing; it's deleted
--   when the SOS ends.
-- * Everyone else in the night gets a push right away (not on the next minute). Replies:
--   "On my way" / "Calling them" / "Called 911", seen by the night, pushed to everyone.
-- * You resolve it ("I'm safe" / "False alarm"); a host or co-host can too. Everyone gets
--   a follow-up. Leaving the night or the night ending closes it (no follow-up: the app
--   asks you to resolve first).
-- * Only people in the night can see an SOS. Emergency contacts (SMS) come in M5.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.sos_alerts (
  id                   uuid primary key,  -- made by the phone (idempotency key)
  session_id           uuid not null references public.sessions (id) on delete cascade,
  user_id              uuid not null references auth.users (id) on delete cascade,
  status               text not null default 'active'
                         check (status in ('active', 'resolved', 'false_alarm', 'closed')),
  latitude             double precision check (latitude between -90 and 90),
  longitude            double precision check (longitude between -180 and 180),
  accuracy_m           real check (accuracy_m >= 0),
  location_at          timestamptz,
  battery_level        real check (battery_level between 0 and 1),
  client_triggered_at  timestamptz,  -- when the phone sent it (may be earlier if it was offline)
  created_at           timestamptz not null default now(),
  resolved_at          timestamptz,
  resolved_by          uuid references auth.users (id) on delete set null,
  check ((latitude is null) = (longitude is null)),
  check ((latitude is null) or location_at is not null),
  check ((status = 'active') = (resolved_at is null)),
  -- Location only while it's open.
  check (status = 'active' or latitude is null)
);

create unique index sos_alerts_one_open on public.sos_alerts (session_id, user_id) where status = 'active';
create index sos_alerts_user on public.sos_alerts (user_id);

create table public.sos_responses (
  sos_id      uuid not null references public.sos_alerts (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  response    text not null check (response in ('on_my_way', 'calling', 'called_911')),
  updated_at  timestamptz not null default now(),
  primary key (sos_id, user_id)
);

create index sos_responses_user on public.sos_responses (user_id);

alter table public.notifications
  add column sos_id uuid references public.sos_alerts (id) on delete cascade,
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'check_in_reminder', 'check_in_urgent', 'check_in_missed', 'check_in_ok',
    'sos', 'sos_response', 'sos_resolved'
  )),
  add constraint notifications_sos_needs_id check ((kind like 'sos%') = (sos_id is not null));

create index notifications_sos on public.notifications (sos_id) where sos_id is not null;

-- ---------------------------------------------------------------------------
-- Who can see
-- ---------------------------------------------------------------------------

-- You sent it, or you're in its night right now.
create function private.can_see_sos(p_sos_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.sos_alerts a
    where a.id = p_sos_id
      and (a.user_id = auth.uid() or private.session_role(a.session_id) is not null)
  )
$$;

revoke all on function private.can_see_sos(uuid) from public, anon;
grant execute on function private.can_see_sos(uuid) to authenticated;

alter table public.sos_alerts enable row level security;
alter table public.sos_responses enable row level security;
revoke all on public.sos_alerts, public.sos_responses from anon, authenticated;
grant select on public.sos_alerts, public.sos_responses to authenticated;

create policy "See SOS alerts in your night"
  on public.sos_alerts for select to authenticated
  using (user_id = auth.uid() or private.session_role(session_id) is not null);

create policy "See replies to SOS alerts you can see"
  on public.sos_responses for select to authenticated
  using (private.can_see_sos(sos_id));

-- ---------------------------------------------------------------------------
-- Push now (SOS can't wait for the next minute)
-- ---------------------------------------------------------------------------

-- Sends waiting pushes right away. Never fails the caller: the every-minute job retries.
create function private.push_now()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.send_pushes();
exception when others then
  raise warning 'push_now failed (%), the every-minute job will retry', sqlstate;
end;
$$;

-- The push text, now with SOS kinds. Lock-screen text never includes locations.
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
-- Closing on leave / night end
-- ---------------------------------------------------------------------------

create function private.participant_left_close_sos()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.sos_alerts
  set status = 'closed', resolved_at = now(),
      latitude = null, longitude = null, accuracy_m = null, location_at = null
  where session_id = new.session_id and user_id = new.user_id and status = 'active';
  return null;
end;
$$;

create trigger session_participants_close_sos
  after update of left_at on public.session_participants
  for each row when (old.left_at is null and new.left_at is not null)
  execute function private.participant_left_close_sos();

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

-- Sends an SOS to everyone else in your live night. Safe to retry with the same id.
-- Returns the id of your open SOS (an earlier one if you already had one open).
create function public.send_sos(
  p_id uuid,
  p_session_id uuid,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m real default null,
  p_location_at timestamptz default null,
  p_battery_level real default null,
  p_triggered_at timestamptz default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_owner uuid;
  v_id uuid;
  v_has_point boolean := p_latitude is not null and p_longitude is not null;
begin
  if p_id is null then
    raise exception 'invalid_sos' using errcode = '22023';
  end if;

  -- A retry of one that already got through.
  select user_id into v_owner from public.sos_alerts where id = p_id;
  if found then
    if v_owner <> v_uid then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return p_id;
  end if;

  if not exists (
    select 1 from public.session_participants sp
    join public.sessions s on s.id = sp.session_id and s.status = 'active'
    where sp.session_id = p_session_id and sp.user_id = v_uid and sp.left_at is null
  ) then
    raise exception 'not_in_night' using errcode = '42501';
  end if;

  insert into public.sos_alerts (
    id, session_id, user_id, latitude, longitude, accuracy_m, location_at,
    battery_level, client_triggered_at
  ) values (
    p_id, p_session_id, v_uid,
    case when v_has_point then p_latitude end,
    case when v_has_point then p_longitude end,
    case when v_has_point then greatest(p_accuracy_m, 0) end,
    case when v_has_point then least(coalesce(p_location_at, now()), now()) end,
    case when p_battery_level between 0 and 1 then p_battery_level end,
    case when p_triggered_at between now() - interval '1 day' and now() + interval '5 minutes'
         then p_triggered_at end
  )
  on conflict do nothing
  returning id into v_id;

  if v_id is null then
    -- Two retries raced (same id), or you already have one open in this night.
    select id into v_id from public.sos_alerts
    where user_id = v_uid and (id = p_id or (session_id = p_session_id and status = 'active'))
    order by (id = p_id) desc
    limit 1;
    if v_id is null then
      raise exception 'not_allowed' using errcode = '42501';  -- the id belongs to someone else
    end if;
    return v_id;
  end if;

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at, sos_id)
  select sp.user_id, p_session_id, v_uid, 'sos', now(), v_id
  from public.session_participants sp
  where sp.session_id = p_session_id and sp.left_at is null and sp.user_id <> v_uid
  on conflict do nothing;

  perform private.push_now();
  return v_id;
end;
$$;

-- Fresh location / battery while your SOS is open. Returns false if it's no longer open.
create function public.update_sos(
  p_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m real default null,
  p_location_at timestamptz default null,
  p_battery_level real default null
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_at timestamptz := least(coalesce(p_location_at, now()), now());
begin
  if p_latitude is null or p_longitude is null then
    raise exception 'invalid_location' using errcode = '22023';
  end if;
  update public.sos_alerts
  set latitude = p_latitude, longitude = p_longitude,
      accuracy_m = greatest(p_accuracy_m, 0), location_at = v_at,
      battery_level = case when p_battery_level between 0 and 1 then p_battery_level else battery_level end
  where id = p_id and user_id = v_uid and status = 'active'
    and (location_at is null or location_at <= v_at);
  if found then
    return true;
  end if;
  return exists (select 1 from public.sos_alerts where id = p_id and user_id = v_uid and status = 'active');
end;
$$;

-- "On my way" / "Calling them" / "Called 911". Changing your reply tells the night again.
create function public.respond_to_sos(p_id uuid, p_response text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_sos record;
  v_old text;
begin
  if p_response is null or p_response not in ('on_my_way', 'calling', 'called_911') then
    raise exception 'invalid_response' using errcode = '22023';
  end if;
  select id, session_id, user_id, status into v_sos from public.sos_alerts where id = p_id;
  if not found or private.session_role(v_sos.session_id) is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_sos.user_id = v_uid then
    raise exception 'own_sos' using errcode = '22023';
  end if;
  if v_sos.status <> 'active' then
    raise exception 'sos_not_active' using errcode = '22023';
  end if;

  select response into v_old from public.sos_responses where sos_id = p_id and user_id = v_uid;
  if v_old = p_response then
    return; -- a retry
  end if;

  insert into public.sos_responses (sos_id, user_id, response)
  values (p_id, v_uid, p_response)
  on conflict (sos_id, user_id) do update set response = excluded.response, updated_at = now();

  -- Older pushes of your reply that haven't gone out yet are replaced by this one.
  delete from public.notifications
  where sos_id = p_id and subject_id = v_uid and kind = 'sos_response' and delivered_at is null;

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at, sos_id)
  select sp.user_id, v_sos.session_id, v_uid, 'sos_response', now(), p_id
  from public.session_participants sp
  where sp.session_id = v_sos.session_id and sp.left_at is null and sp.user_id <> v_uid
  on conflict do nothing;

  perform private.push_now();
end;
$$;

-- "I'm safe" (resolved) or "False alarm". You, or a host/co-host of the night.
-- Safe to retry: resolving one that's already closed does nothing.
create function public.resolve_sos(p_id uuid, p_outcome text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_sos record;
begin
  if p_outcome is null or p_outcome not in ('resolved', 'false_alarm') then
    raise exception 'invalid_outcome' using errcode = '22023';
  end if;
  select id, session_id, user_id, status into v_sos from public.sos_alerts where id = p_id for update;
  if not found or (v_sos.user_id <> v_uid and not private.is_manager(v_sos.session_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_sos.status <> 'active' then
    return;
  end if;

  update public.sos_alerts
  set status = p_outcome, resolved_at = now(), resolved_by = v_uid,
      latitude = null, longitude = null, accuracy_m = null, location_at = null
  where id = p_id;

  -- Pushes about it that haven't gone out yet are moot now.
  delete from public.notifications where sos_id = p_id and delivered_at is null;

  insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at, sos_id)
  select sp.user_id, v_sos.session_id, v_uid, 'sos_resolved', now(), p_id
  from public.session_participants sp
  where sp.session_id = v_sos.session_id and sp.left_at is null and sp.user_id <> v_uid
  on conflict do nothing;

  perform private.push_now();
end;
$$;

revoke all on function
  private.push_now(),
  private.push_message(uuid),
  private.participant_left_close_sos()
from public, anon, authenticated;

revoke all on function
  public.send_sos(uuid, uuid, double precision, double precision, real, timestamptz, real, timestamptz),
  public.update_sos(uuid, double precision, double precision, real, timestamptz, real),
  public.respond_to_sos(uuid, text),
  public.resolve_sos(uuid, text)
from public, anon;

grant execute on function
  public.send_sos(uuid, uuid, double precision, double precision, real, timestamptz, real, timestamptz),
  public.update_sos(uuid, double precision, double precision, real, timestamptz, real),
  public.respond_to_sos(uuid, text),
  public.resolve_sos(uuid, text)
to authenticated;
