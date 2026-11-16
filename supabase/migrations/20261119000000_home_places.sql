-- M9: saved Home for "Get home" ride links (decided 2026-11-19, see docs/decisions.md).
--
-- * Dorm-friendly: a name you choose ("Pentagon, Building 3") plus a pinned spot.
-- * Its own table, not profiles: friends can read your profile, but only you can read
--   your Home. Deleted with your account.

create table public.home_places (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  latitude    double precision not null check (latitude between -90 and 90),
  longitude   double precision not null check (longitude between -180 and 180),
  updated_at  timestamptz not null default now()
);

alter table public.home_places enable row level security;
revoke all on public.home_places from anon, authenticated;
grant select on public.home_places to authenticated;

create policy "See only your own Home"
  on public.home_places for select to authenticated
  using (user_id = auth.uid());

create function public.set_home(p_name text, p_latitude double precision, p_longitude double precision)
returns public.home_places
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_row public.home_places;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 60 then
    raise exception 'invalid_home_name' using errcode = '22023';
  end if;
  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'invalid_location' using errcode = '22023';
  end if;
  insert into public.home_places (user_id, name, latitude, longitude)
  values (v_uid, btrim(p_name), p_latitude, p_longitude)
  on conflict (user_id) do update
    set name = excluded.name, latitude = excluded.latitude, longitude = excluded.longitude, updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

create function public.clear_home()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  delete from public.home_places where user_id = v_uid;
end;
$$;

revoke all on function public.set_home(text, double precision, double precision), public.clear_home() from public, anon;
grant execute on function public.set_home(text, double precision, double precision), public.clear_home() to authenticated;
