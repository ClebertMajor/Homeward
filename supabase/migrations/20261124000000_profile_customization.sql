-- Profile customization: a short status/bio, an avatar color, and a profile photo.
--
-- Privacy: these follow the same rule as your name. The existing profiles policy
-- (private.can_see_profile: you, friends, people in a night with you, invites) already
-- covers the new columns, and photo files use the same check.
--
-- Photos live in a private Storage bucket at avatars/<user id>/<file>. Only you can write
-- your own folder. Others can read a file only if they can see your profile, and only
-- through short-lived signed links. Deleting your account removes your profile, so
-- nobody can read leftover files; the app also deletes your files before deleting the account.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column bio text check (bio is null or char_length(bio) between 1 and 80),
  add column avatar_color text check (
    avatar_color is null or avatar_color in ('green', 'mint', 'purple', 'amber', 'rose', 'sky', 'tan')
  ),
  add column avatar_path text check (
    avatar_path is null or (avatar_path like id::text || '/%' and char_length(avatar_path) <= 200)
  );

-- ---------------------------------------------------------------------------
-- Writes (clients never write profiles directly)
-- ---------------------------------------------------------------------------

-- Bio and color. An empty or blank bio clears it.
create function public.update_profile_details(p_bio text, p_avatar_color text)
returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_bio text := nullif(btrim(coalesce(p_bio, '')), '');
  v_profile public.profiles;
begin
  if v_bio is not null and char_length(v_bio) > 80 then
    raise exception 'bio_too_long' using errcode = '22023';
  end if;
  update public.profiles
  set bio = v_bio, avatar_color = p_avatar_color
  where id = v_uid
  returning * into v_profile;
  if v_profile.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  return v_profile;
end;
$$;

-- Point your profile at a photo you uploaded to your own folder (or null to remove it).
create function public.set_profile_avatar(p_path text)
returns public.profiles
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_profile public.profiles;
begin
  if p_path is not null then
    if p_path not like v_uid::text || '/%' then
      raise exception 'not_your_photo' using errcode = '42501';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'avatars' and name = p_path) then
      raise exception 'photo_not_found' using errcode = 'P0002';
    end if;
  end if;
  update public.profiles set avatar_path = p_path where id = v_uid
  returning * into v_profile;
  if v_profile.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  return v_profile;
end;
$$;

revoke all on function
  public.update_profile_details(text, text),
  public.set_profile_avatar(text)
from public, anon;

grant execute on function
  public.update_profile_details(text, text),
  public.set_profile_avatar(text)
to authenticated;

-- ---------------------------------------------------------------------------
-- Photo storage
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 3145728, array['image/jpeg', 'image/png', 'image/heic', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Whose folder a file is in (avatars/<user id>/...). Null if the folder isn't a user id.
create function private.avatar_owner(p_name text)
returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

grant execute on function private.avatar_owner(text) to authenticated;

create policy "Upload photos to your own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and private.avatar_owner(name) = auth.uid());

create policy "Replace photos in your own folder"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and private.avatar_owner(name) = auth.uid())
  with check (bucket_id = 'avatars' and private.avatar_owner(name) = auth.uid());

create policy "Delete photos in your own folder"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and private.avatar_owner(name) = auth.uid());

create policy "See photos of people whose profile you can see"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'avatars'
    and private.avatar_owner(name) is not null
    and private.can_see_profile(private.avatar_owner(name))
    and exists (select 1 from public.profiles p where p.id = private.avatar_owner(name))
  );
