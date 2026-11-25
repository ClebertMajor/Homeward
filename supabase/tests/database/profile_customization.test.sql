-- Profile customization: bio, avatar color, and profile photos (who can write, who can see).
begin;
select plan(20);

-- ---------------------------------------------------------------------------
-- Test helpers
-- ---------------------------------------------------------------------------
create function pg_temp.new_user(p_email text) returns uuid language sql as $$
  insert into auth.users (id, email, aud, role)
  values (gen_random_uuid(), p_email, 'authenticated', 'authenticated')
  returning id
$$;

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

create temp table ids (k text primary key, v uuid);
create function pg_temp.id(p_k text) returns uuid language sql stable as $$
  select v from ids where k = p_k
$$;

-- How many of alice's photo files the current user can see.
create function pg_temp.sees_alice_photo() returns int language sql as $$
  select count(*)::int from storage.objects
  where bucket_id = 'avatars' and name like (select v::text from ids where k = 'alice') || '/%'
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;
grant all on ids to anon, authenticated;

insert into ids values
  ('alice', pg_temp.new_user('alice@test.local')),
  ('bob',   pg_temp.new_user('bob@test.local')),    -- alice's friend
  ('carol', pg_temp.new_user('carol@test.local'));  -- a stranger

insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
select v, initcap(k), (select id from public.campuses where slug = 'lsu'), now() from ids;

insert into public.friendships (requester_id, addressee_id, status, responded_at)
values (pg_temp.id('alice'), pg_temp.id('bob'), 'accepted', now());

-- alice's photo file (as if uploaded through Storage).
insert into storage.objects (bucket_id, name, owner_id)
values ('avatars', pg_temp.id('alice')::text || '/me.jpg', pg_temp.id('alice')::text);

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select has_column('public', 'profiles', 'bio', 'profiles have a bio');
select has_column('public', 'profiles', 'avatar_color', 'profiles have an avatar color');
select has_column('public', 'profiles', 'avatar_path', 'profiles have a photo path');
select ok((select not public from storage.buckets where id = 'avatars'), 'the photo bucket is private');

-- ---------------------------------------------------------------------------
-- Bio and color
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('alice'));

select lives_ok($$select public.update_profile_details('  Tigerland tonight  ', 'purple')$$, 'can set a bio and color');
select is((select bio from public.profiles where id = auth.uid()), 'Tigerland tonight', 'bio is trimmed');
select throws_ok($$select public.update_profile_details(repeat('x', 81), null)$$,
  '22023', 'bio_too_long', 'bio over 80 characters is rejected');
select throws_ok($$select public.update_profile_details('hi', 'neon')$$,
  '23514', null, 'unknown avatar color is rejected');
select lives_ok($$select public.update_profile_details('   ', null)$$, 'blank bio clears it');
select is((select bio from public.profiles where id = auth.uid()), null, 'bio cleared');
select throws_ok($$update public.profiles set bio = 'sneaky' where id = auth.uid()$$,
  '42501', null, 'cannot write profiles directly');
select public.update_profile_details('Tigerland tonight', 'purple');

-- ---------------------------------------------------------------------------
-- Setting the photo
-- ---------------------------------------------------------------------------
select throws_ok(format($$select public.set_profile_avatar(%L)$$, pg_temp.id('bob')::text || '/me.jpg'),
  '42501', 'not_your_photo', 'cannot point your profile at someone else''s file');
select throws_ok(format($$select public.set_profile_avatar(%L)$$, pg_temp.id('alice')::text || '/missing.jpg'),
  'P0002', 'photo_not_found', 'cannot point at a file that was never uploaded');
select lives_ok(format($$select public.set_profile_avatar(%L)$$, pg_temp.id('alice')::text || '/me.jpg'),
  'can set your own uploaded photo');

-- ---------------------------------------------------------------------------
-- Who can see it
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('bob'));
select is((select bio from public.profiles where id = pg_temp.id('alice')), 'Tigerland tonight', 'a friend sees the bio');
select is(pg_temp.sees_alice_photo(), 1, 'a friend can read the photo file');

select pg_temp.as_user(pg_temp.id('carol'));
select is((select count(*)::int from public.profiles where id = pg_temp.id('alice')), 0, 'a stranger cannot see the profile or bio');
select is(pg_temp.sees_alice_photo(), 0, 'a stranger cannot read the photo file');

select throws_ok(
  format($$insert into storage.objects (bucket_id, name, owner_id) values ('avatars', %L, auth.uid()::text)$$,
    pg_temp.id('alice')::text || '/fake.jpg'),
  '42501', null, 'cannot upload into someone else''s folder');

-- ---------------------------------------------------------------------------
-- After the account is deleted, leftover files are unreadable
-- ---------------------------------------------------------------------------
select pg_temp.as_admin();
delete from public.profiles where id = pg_temp.id('alice');
select pg_temp.as_user(pg_temp.id('bob'));
select is(pg_temp.sees_alice_photo(), 0, 'nobody can read photos of a deleted profile');

select * from finish();
rollback;
