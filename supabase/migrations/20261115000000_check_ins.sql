-- M4 step 1: check-ins with server-side escalation.
--
-- Rules (decided 2026-11-13):
-- * Everyone in a live night has a check-in timer, on by default. Each person can turn
--   their own off (the night sees that). Interval: 45 minutes by default; a host or
--   co-host can set 45-60.
-- * Checking in resets your timer. One snooze per person per night, +15 minutes.
-- * Escalation, run by the server every minute (never by the phone):
--     stage 1  at the due time         -> reminder to you
--     stage 2  5 minutes later (grace) -> louder reminder to you
--     stage 3  10 minutes after due    -> everyone else in the night is told you missed it
--   Checking in after stage 3 tells the night you're OK.
-- * Alerts go into an outbox (public.notifications), exactly once per person, stage and
--   due time, even if the job runs twice. Delivery (push) reads the outbox in M4 step 3.
--   The outbox never stores locations; the app shows the live shared location instead.
-- * Leaving or the night ending clears your timer and deletes your undelivered alerts.
--   When a night ends its alerts are deleted.

-- ---------------------------------------------------------------------------
-- Columns and tables
-- ---------------------------------------------------------------------------

alter table public.sessions
  add column check_in_interval_minutes integer not null default 45
    check (check_in_interval_minutes between 45 and 60);

alter table public.session_participants
  add column check_ins_enabled boolean not null default true,
  add column check_in_due_at timestamptz,
  add column last_checked_in_at timestamptz,
  add column check_in_snooze_used boolean not null default false,
  -- 0 = fine, 1 = reminded, 2 = reminded again, 3 = the night was told
  add column check_in_stage smallint not null default 0 check (check_in_stage between 0 and 3),
  add constraint check_in_due_needs_enabled check (check_ins_enabled or check_in_due_at is null);

create index session_participants_check_in_due
  on public.session_participants (check_in_due_at) where check_in_due_at is not null;

create table public.notifications (
  id               uuid primary key default gen_random_uuid(),
  recipient_id     uuid not null references auth.users (id) on delete cascade,
  session_id       uuid not null references public.sessions (id) on delete cascade,
  -- Who the alert is about (the person who is due or missed it).
  subject_id       uuid not null references auth.users (id) on delete cascade,
  kind             text not null check (kind in ('check_in_reminder', 'check_in_urgent', 'check_in_missed', 'check_in_ok')),
  -- The check-in this alert belongs to (makes alerts idempotent per due time).
  due_at           timestamptz not null,
  created_at       timestamptz not null default now(),
  delivered_at     timestamptz,
  unique (recipient_id, subject_id, kind, due_at)
);

create index notifications_undelivered on public.notifications (created_at) where delivered_at is null;
create index notifications_recipient on public.notifications (recipient_id, created_at desc);
create index notifications_session on public.notifications (session_id);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create policy "See your own alerts"
  on public.notifications for select to authenticated
  using (recipient_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Timer lifecycle
-- ---------------------------------------------------------------------------

-- Joining a live night (or rejoining) starts your timer.
create function private.participant_check_in_start()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_minutes integer;
begin
  if new.left_at is null and (tg_op = 'INSERT' or old.left_at is not null) then
    select status, check_in_interval_minutes into v_status, v_minutes
    from public.sessions where id = new.session_id;
    new.check_in_stage := 0;
    new.check_in_due_at := case
      when v_status = 'active' and new.check_ins_enabled then now() + make_interval(mins => v_minutes)
      else null
    end;
  end if;
  return new;
end;
$$;

create trigger session_participants_check_in_start
  before insert or update of left_at on public.session_participants
  for each row execute function private.participant_check_in_start();

-- Starting a night starts everyone's timer.
create function private.session_started_check_ins()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.session_participants
  set check_in_due_at = now() + make_interval(mins => new.check_in_interval_minutes),
      check_in_stage = 0
  where session_id = new.id and left_at is null and check_ins_enabled;
  return null;
end;
$$;

create trigger sessions_started_check_ins
  after update of status on public.sessions
  for each row when (old.status <> 'active' and new.status = 'active')
  execute function private.session_started_check_ins();

-- Leaving (extends the M3/redesign trigger function): also clears your timer and deletes
-- undelivered alerts to or about you in this night.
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
  delete from public.session_locations
  where session_id = new.session_id and user_id = new.user_id;
  delete from public.session_invite_codes
  where session_id = new.session_id and user_id = new.user_id;
  delete from public.notifications
  where session_id = new.session_id and delivered_at is null
    and (recipient_id = new.user_id or subject_id = new.user_id);
  return new;
end;
$$;

-- Session-end hook, now also deleting the night's alerts.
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
  delete from public.notifications where session_id = p_session_id;
  perform private.close_invites(p_session_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Escalation (pg_cron, every minute)
-- ---------------------------------------------------------------------------

-- Which stage someone should be at, given their due time.
create function private.check_in_stage_for(p_due_at timestamptz, p_now timestamptz)
returns smallint
language sql immutable
as $$
  select (case
    when p_due_at is null or p_now < p_due_at then 0
    when p_now < p_due_at + interval '5 minutes' then 1
    when p_now < p_due_at + interval '10 minutes' then 2
    else 3
  end)::smallint
$$;

-- Moves everyone who is overdue up the ladder and queues the alerts for each new stage.
-- Safe to run any time and as often as you like: alerts are unique per due time.
-- Returns how many people moved up a stage.
create function private.process_check_ins()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_target smallint;
  v_count integer := 0;
begin
  for v_row in
    select sp.session_id, sp.user_id, sp.check_in_due_at, sp.check_in_stage
    from public.session_participants sp
    join public.sessions s on s.id = sp.session_id and s.status = 'active'
    where sp.left_at is null
      and sp.check_ins_enabled
      and sp.check_in_due_at is not null
      and sp.check_in_due_at <= now()
      and sp.check_in_stage < 3
    for update of sp skip locked
  loop
    v_target := private.check_in_stage_for(v_row.check_in_due_at, now());
    if v_target <= v_row.check_in_stage then
      continue;
    end if;

    update public.session_participants set check_in_stage = v_target
    where session_id = v_row.session_id and user_id = v_row.user_id;
    v_count := v_count + 1;

    -- To you: a reminder at stage 1, and a louder one from stage 2 on.
    insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
    values (v_row.user_id, v_row.session_id, v_row.user_id,
            case when v_target = 1 then 'check_in_reminder' else 'check_in_urgent' end,
            v_row.check_in_due_at)
    on conflict do nothing;

    -- To everyone else in the night, once, at stage 3.
    if v_target = 3 then
      insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
      select other.user_id, v_row.session_id, v_row.user_id, 'check_in_missed', v_row.check_in_due_at
      from public.session_participants other
      where other.session_id = v_row.session_id and other.left_at is null and other.user_id <> v_row.user_id
      on conflict do nothing;
    end if;
  end loop;
  return v_count;
end;
$$;

revoke all on function
  private.participant_check_in_start(),
  private.session_started_check_ins(),
  private.participant_leaving(),
  private.on_session_ended(uuid),
  private.check_in_stage_for(timestamptz, timestamptz),
  private.process_check_ins()
from public, anon, authenticated;

select cron.schedule('process-check-ins', '* * * * *', $$select private.process_check_ins()$$);

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

-- "I'm OK": resets your timer. If the night had been told you missed one, it's told you're OK.
-- Returns your next due time.
create function public.check_in(p_session_id uuid)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_minutes integer;
  v_old_due timestamptz;
  v_old_stage smallint;
  v_due timestamptz;
begin
  select check_in_interval_minutes into v_minutes
  from public.sessions where id = p_session_id and status = 'active';
  if v_minutes is null then
    raise exception 'session_not_active' using errcode = '22023';
  end if;

  select check_in_due_at, check_in_stage into v_old_due, v_old_stage
  from public.session_participants
  where session_id = p_session_id and user_id = v_uid and left_at is null
  for update;
  if not found then
    raise exception 'not_in_night' using errcode = '42501';
  end if;

  v_due := now() + make_interval(mins => v_minutes);
  update public.session_participants
  set last_checked_in_at = now(),
      check_in_stage = 0,
      check_in_due_at = case when check_ins_enabled then v_due else null end
  where session_id = p_session_id and user_id = v_uid;

  if v_old_stage = 3 and v_old_due is not null then
    insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
    select other.user_id, p_session_id, v_uid, 'check_in_ok', v_old_due
    from public.session_participants other
    where other.session_id = p_session_id and other.left_at is null and other.user_id <> v_uid
    on conflict do nothing;
  end if;

  -- Reminders still waiting to go out are now moot.
  delete from public.notifications
  where session_id = p_session_id and subject_id = v_uid and delivered_at is null
    and kind in ('check_in_reminder', 'check_in_urgent', 'check_in_missed');
  return v_due;
end;
$$;

-- One snooze per night: +15 minutes from your due time (or from now, if you're already late).
create function public.snooze_check_in(p_session_id uuid)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_row record;
  v_due timestamptz;
begin
  if not exists (select 1 from public.sessions where id = p_session_id and status = 'active') then
    raise exception 'session_not_active' using errcode = '22023';
  end if;
  select check_in_due_at, check_in_snooze_used, check_in_stage into v_row
  from public.session_participants
  where session_id = p_session_id and user_id = v_uid and left_at is null
  for update;
  if not found then
    raise exception 'not_in_night' using errcode = '42501';
  end if;
  if v_row.check_in_due_at is null then
    raise exception 'check_ins_off' using errcode = '22023';
  end if;
  if v_row.check_in_snooze_used then
    raise exception 'snooze_used' using errcode = '22023';
  end if;
  if v_row.check_in_stage = 3 then
    -- The night already knows; snoozing would hide that. Check in instead.
    raise exception 'check_in_missed' using errcode = '22023';
  end if;

  v_due := greatest(v_row.check_in_due_at, now()) + interval '15 minutes';
  update public.session_participants
  set check_in_due_at = v_due, check_in_stage = 0, check_in_snooze_used = true
  where session_id = p_session_id and user_id = v_uid;
  delete from public.notifications
  where session_id = p_session_id and subject_id = v_uid and delivered_at is null
    and kind in ('check_in_reminder', 'check_in_urgent');
  return v_due;
end;
$$;

-- Turn your own check-ins on or off for this night (the night can see it).
create function public.set_check_ins_enabled(p_session_id uuid, p_enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
  v_minutes integer;
begin
  select status, check_in_interval_minutes into v_status, v_minutes
  from public.sessions where id = p_session_id;
  update public.session_participants
  set check_ins_enabled = coalesce(p_enabled, true),
      check_in_stage = 0,
      check_in_due_at = case
        when coalesce(p_enabled, true) and v_status = 'active' then now() + make_interval(mins => v_minutes)
        else null
      end
  where session_id = p_session_id and user_id = v_uid and left_at is null;
  if not found then
    raise exception 'not_in_night' using errcode = '42501';
  end if;
  delete from public.notifications
  where session_id = p_session_id and subject_id = v_uid and delivered_at is null
    and kind in ('check_in_reminder', 'check_in_urgent', 'check_in_missed');
end;
$$;

-- Host or co-host sets the interval (45-60 minutes). Applies from each person's next check-in.
create function public.set_check_in_interval(p_session_id uuid, p_minutes integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.is_manager(p_session_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes not between 45 and 60 then
    raise exception 'invalid_check_in_interval' using errcode = '22023';
  end if;
  update public.sessions set check_in_interval_minutes = p_minutes where id = p_session_id;
end;
$$;

revoke all on function
  public.check_in(uuid),
  public.snooze_check_in(uuid),
  public.set_check_ins_enabled(uuid, boolean),
  public.set_check_in_interval(uuid, integer)
from public, anon;

grant execute on function
  public.check_in(uuid),
  public.snooze_check_in(uuid),
  public.set_check_ins_enabled(uuid, boolean),
  public.set_check_in_interval(uuid, integer)
to authenticated;
