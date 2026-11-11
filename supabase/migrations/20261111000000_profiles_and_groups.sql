-- M1: profiles, groups, members, invites.
--
-- Design notes
-- * Clients never write these tables directly. Every write goes through a
--   security-definer function below, so rules (18+, group cap, roles, ownership
--   hand-off) live in the database, not in app code.
-- * Reads are governed by RLS. Helper checks live in the `private` schema, which
--   is not exposed through the API.
-- * Birth dates are checked at signup and never stored; we keep only the time the
--   user confirmed they are 18+. (Flagged for legal review: age verification.)

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  display_name     text not null check (char_length(btrim(display_name)) between 1 and 40),
  campus_id        uuid not null references public.campuses (id),
  age_confirmed_at timestamptz not null,
  created_at       timestamptz not null default now()
);

create table public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 50),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.group_members (
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- Exactly one owner per group.
create unique index group_members_one_owner on public.group_members (group_id) where role = 'owner';
create index group_members_user_id on public.group_members (user_id);

create table public.group_invites (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  code        text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  revoked_at  timestamptz
);

create index group_invites_group_id on public.group_invites (group_id);

alter table public.profiles      enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;

-- No direct writes from clients; reads are filtered by the policies below.
revoke all on public.profiles, public.groups, public.group_members, public.group_invites
  from anon, authenticated;
grant select on public.profiles, public.groups, public.group_members, public.group_invites
  to authenticated;

-- ---------------------------------------------------------------------------
-- Private helpers (security definer so policies don't recurse through RLS)
-- ---------------------------------------------------------------------------

create function private.group_role(p_group_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select role from public.group_members
  where group_id = p_group_id and user_id = auth.uid()
$$;

create function private.is_group_member(p_group_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.group_role(p_group_id) is not null
$$;

create function private.shares_group_with(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members me
    join public.group_members them on them.group_id = me.group_id
    where me.user_id = auth.uid() and them.user_id = p_user_id
  )
$$;

create function private.require_user()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- Removes a user from a group, handing ownership to the longest-standing admin
-- (then member). Deletes the group if they were the last member.
create function private.remove_from_group(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_next uuid;
begin
  -- Lock the group so concurrent leaves/joins can't race the ownership hand-off.
  perform 1 from public.groups where id = p_group_id for update;

  delete from public.group_members
  where group_id = p_group_id and user_id = p_user_id
  returning role into v_role;

  if v_role is null then
    return;
  end if;

  if not exists (select 1 from public.group_members where group_id = p_group_id) then
    delete from public.groups where id = p_group_id;
    return;
  end if;

  if v_role = 'owner' then
    select user_id into v_next
    from public.group_members
    where group_id = p_group_id
    order by (role = 'admin') desc, joined_at, user_id
    limit 1;

    update public.group_members set role = 'owner'
    where group_id = p_group_id and user_id = v_next;
  end if;
end;
$$;

revoke all on all functions in schema private from public, anon;
grant execute on function private.group_role(uuid), private.is_group_member(uuid),
  private.shares_group_with(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Read policies
-- ---------------------------------------------------------------------------

create policy "See own profile and profiles of group-mates"
  on public.profiles for select to authenticated
  using (id = auth.uid() or private.shares_group_with(id));

create policy "Members see their groups"
  on public.groups for select to authenticated
  using (private.is_group_member(id));

create policy "Members see their group's members"
  on public.group_members for select to authenticated
  using (private.is_group_member(group_id));

create policy "Owners and admins see their group's invites"
  on public.group_invites for select to authenticated
  using (private.group_role(group_id) in ('owner', 'admin'));

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

-- Finish signup: 18+ check, name, campus. Birth date is not stored.
create function public.complete_signup(p_display_name text, p_birth_date date, p_campus_id uuid)
returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_profile public.profiles;
begin
  if p_birth_date is null or p_birth_date > current_date or p_birth_date < date '1900-01-01' then
    raise exception 'invalid_birth_date' using errcode = '22023';
  end if;
  if p_birth_date > (current_date - interval '18 years')::date then
    raise exception 'age_requirement_not_met' using errcode = '22023';
  end if;
  if not exists (select 1 from public.campuses where id = p_campus_id and is_active) then
    raise exception 'invalid_campus' using errcode = '22023';
  end if;

  insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  values (v_uid, btrim(p_display_name), p_campus_id, now())
  on conflict (id) do nothing
  returning * into v_profile;

  if v_profile.id is null then
    raise exception 'profile_already_exists' using errcode = '23505';
  end if;
  return v_profile;
end;
$$;

create function public.update_profile(p_display_name text, p_campus_id uuid)
returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_profile public.profiles;
begin
  if not exists (select 1 from public.campuses where id = p_campus_id and is_active) then
    raise exception 'invalid_campus' using errcode = '22023';
  end if;
  update public.profiles
  set display_name = btrim(p_display_name), campus_id = p_campus_id
  where id = v_uid
  returning * into v_profile;
  if v_profile.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  return v_profile;
end;
$$;

create function public.create_group(p_name text)
returns public.groups
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_group public.groups;
begin
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_required' using errcode = '42501';
  end if;
  insert into public.groups (name, created_by) values (btrim(p_name), v_uid)
  returning * into v_group;
  insert into public.group_members (group_id, user_id, role) values (v_group.id, v_uid, 'owner');
  return v_group;
end;
$$;

create function public.rename_group(p_group_id uuid, p_name text)
returns public.groups
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_group public.groups;
begin
  if coalesce(private.group_role(p_group_id), '') not in ('owner', 'admin') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.groups set name = btrim(p_name) where id = p_group_id
  returning * into v_group;
  return v_group;
end;
$$;

-- Owner/admin creates an invite code (7-day expiry).
create function public.create_invite(p_group_id uuid)
returns public.group_invites
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  -- No 0/O/1/I to avoid misreading codes in the dark.
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text;
  v_invite public.group_invites;
begin
  if coalesce(private.group_role(p_group_id), '') not in ('owner', 'admin') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  loop
    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      -- 256 is a multiple of 32, so this has no modulo bias.
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.group_invites (group_id, code, created_by)
      values (p_group_id, v_code, v_uid)
      returning * into v_invite;
      exit;
    exception when unique_violation then
      -- Astronomically rare; try another code.
    end;
  end loop;
  return v_invite;
end;
$$;

create function public.revoke_invite(p_invite_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_group_id uuid;
begin
  select group_id into v_group_id from public.group_invites where id = p_invite_id;
  if v_group_id is null or coalesce(private.group_role(v_group_id), '') not in ('owner', 'admin') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.group_invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite_id;
end;
$$;

-- Join with a code. Idempotent: joining a group you're already in returns it.
create function public.join_group(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_group_id uuid;
  v_max_members constant int := 10;
begin
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_required' using errcode = '42501';
  end if;

  select group_id into v_group_id
  from public.group_invites
  where code = upper(btrim(p_code)) and revoked_at is null and expires_at > now();

  if v_group_id is null then
    -- Same error for unknown, expired, and revoked codes: reveals nothing.
    raise exception 'invalid_invite' using errcode = '22023';
  end if;

  -- Lock the group so two people can't both take the 10th spot.
  perform 1 from public.groups where id = v_group_id for update;

  if exists (select 1 from public.group_members where group_id = v_group_id and user_id = v_uid) then
    return v_group_id;
  end if;

  if (select count(*) from public.group_members where group_id = v_group_id) >= v_max_members then
    raise exception 'group_full' using errcode = '23514';
  end if;

  insert into public.group_members (group_id, user_id, role) values (v_group_id, v_uid, 'member');
  return v_group_id;
end;
$$;

-- Leave instantly. Ownership passes on automatically.
create function public.leave_group(p_group_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  perform private.remove_from_group(p_group_id, v_uid);
end;
$$;

-- Owner can make someone admin or member. Admins cannot change roles.
create function public.set_member_role(p_group_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if private.group_role(p_group_id) is distinct from 'owner' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'member') or p_user_id = v_uid then
    raise exception 'invalid_role_change' using errcode = '22023';
  end if;
  update public.group_members set role = p_role
  where group_id = p_group_id and user_id = p_user_id;
  if not found then
    raise exception 'not_a_member' using errcode = 'P0002';
  end if;
end;
$$;

-- Owner can remove anyone else; admins can remove regular members only.
create function public.remove_member(p_group_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_my_role text := private.group_role(p_group_id);
  v_their_role text;
begin
  select role into v_their_role from public.group_members
  where group_id = p_group_id and user_id = p_user_id;

  if p_user_id = v_uid or v_their_role is null
     or not (v_my_role = 'owner' or (v_my_role = 'admin' and v_their_role = 'member')) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform private.remove_from_group(p_group_id, p_user_id);
end;
$$;

-- Delete the caller's account and all their data. Groups they own are handed
-- off (or deleted if they were the last member) before the auth user is removed;
-- everything else cascades.
create function public.delete_my_account()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_group_id uuid;
begin
  for v_group_id in select group_id from public.group_members where user_id = v_uid loop
    perform private.remove_from_group(v_group_id, v_uid);
  end loop;
  delete from auth.users where id = v_uid;
end;
$$;

revoke all on function
  public.complete_signup(text, date, uuid),
  public.update_profile(text, uuid),
  public.create_group(text),
  public.rename_group(uuid, text),
  public.create_invite(uuid),
  public.revoke_invite(uuid),
  public.join_group(text),
  public.leave_group(uuid),
  public.set_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.delete_my_account()
from public, anon;

grant execute on function
  public.complete_signup(text, date, uuid),
  public.update_profile(text, uuid),
  public.create_group(text),
  public.rename_group(uuid, text),
  public.create_invite(uuid),
  public.revoke_invite(uuid),
  public.join_group(text),
  public.leave_group(uuid),
  public.set_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.delete_my_account()
to authenticated;
