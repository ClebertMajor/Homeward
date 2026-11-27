-- Changing the check-in interval restarts timers right away, so "Check in by …" matches the
-- new interval instead of waiting for each person's next check-in.
--
-- Safety: only people whose timer is running and who aren't late yet (stage 0) are reset.
-- Anyone already reminded or reported missed keeps their escalation; changing the interval
-- must never hide a missed check-in. People with check-ins off or heading home have no
-- timer and are untouched.
--
-- Returns the caller's new due time (null if they have no running timer) so their phone
-- reminder can be updated straight away.

drop function public.set_check_in_interval(uuid, integer);

create function public.set_check_in_interval(p_session_id uuid, p_minutes integer)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_status text;
  v_due timestamptz;
begin
  if not private.is_manager(p_session_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_minutes is null or p_minutes not between 15 and 120 or p_minutes % 5 <> 0 then
    raise exception 'invalid_check_in_interval' using errcode = '22023';
  end if;

  update public.sessions set check_in_interval_minutes = p_minutes
  where id = p_session_id
  returning status into v_status;

  if v_status = 'active' then
    update public.session_participants
    set check_in_due_at = now() + make_interval(mins => p_minutes)
    where session_id = p_session_id
      and left_at is null
      and check_ins_enabled
      and check_in_due_at is not null
      and check_in_stage = 0;
  end if;

  select check_in_due_at into v_due
  from public.session_participants
  where session_id = p_session_id and user_id = v_uid and left_at is null;
  return v_due;
end;
$$;

revoke all on function public.set_check_in_interval(uuid, integer) from public, anon;
grant execute on function public.set_check_in_interval(uuid, integer) to authenticated;
