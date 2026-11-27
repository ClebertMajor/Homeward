-- Wider check-in interval: a host or co-host can pick 15 minutes to 2 hours, in 5-minute
-- steps (was 45-60). The default stays 45 minutes.
--
-- Escalation is measured from each person's due time (+5 minutes louder reminder,
-- +10 minutes the night is told), not as a share of the interval, so it works the same
-- for short and long intervals. Changing the interval applies from each person's next
-- check-in, as before. Widening only: every existing value (45-60) is still valid.

alter table public.sessions
  drop constraint sessions_check_in_interval_minutes_check;

alter table public.sessions
  add constraint sessions_check_in_interval_minutes_check
    check (check_in_interval_minutes between 15 and 120 and check_in_interval_minutes % 5 = 0);

-- Host or co-host sets the interval (15-120 minutes, 5-minute steps).
create or replace function public.set_check_in_interval(p_session_id uuid, p_minutes integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.is_manager(p_session_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes not between 15 and 120 or p_minutes % 5 <> 0 then
    raise exception 'invalid_check_in_interval' using errcode = '22023';
  end if;
  update public.sessions set check_in_interval_minutes = p_minutes where id = p_session_id;
end;
$$;
