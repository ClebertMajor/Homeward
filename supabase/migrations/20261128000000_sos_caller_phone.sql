-- Your phone number, so people in your night can call you when you send an SOS.
--
-- Privacy:
-- * Optional. Stored in the private schema: clients can't read or write the table.
-- * You set, read and clear your own number through functions.
-- * Someone else gets your number only from sos_caller_phone: they must be in the night of
--   your SOS right now, and the SOS must still be open. Nothing else exposes it (not your
--   profile, not friends, not the night).
-- * Deleting your account deletes it (cascade from auth.users).

create table private.user_phones (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  phone      text not null check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  updated_at timestamptz not null default now()
);

revoke all on private.user_phones from public, anon, authenticated;

-- Set your number (US, +1XXXXXXXXXX), or clear it with null / ''.
create function public.set_my_phone(p_phone text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_phone is null then
    delete from private.user_phones where user_id = v_uid;
    return;
  end if;
  if v_phone !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$' then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;
  insert into private.user_phones (user_id, phone) values (v_uid, v_phone)
  on conflict (user_id) do update set phone = excluded.phone, updated_at = now();
end;
$$;

-- Your own number, or null.
create function public.my_phone()
returns text
language sql stable security definer set search_path = ''
as $$
  select phone from private.user_phones where user_id = private.require_user()
$$;

-- The number of whoever sent this SOS, for calling them. Null if they didn't add one.
-- Only while it's open, only for people in its night, and never for your own SOS.
create function public.sos_caller_phone(p_sos_id uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_sos record;
begin
  select session_id, user_id, status into v_sos from public.sos_alerts where id = p_sos_id;
  if not found or v_sos.user_id = v_uid or private.session_role(v_sos.session_id) is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_sos.status <> 'active' then
    raise exception 'sos_not_active' using errcode = '22023';
  end if;
  return (select phone from private.user_phones where user_id = v_sos.user_id);
end;
$$;

revoke all on function
  public.set_my_phone(text),
  public.my_phone(),
  public.sos_caller_phone(uuid)
from public, anon;

grant execute on function
  public.set_my_phone(text),
  public.my_phone(),
  public.sos_caller_phone(uuid)
to authenticated;
