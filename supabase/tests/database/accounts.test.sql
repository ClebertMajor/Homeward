-- Accounts: signup, the 18+ gate, who can see your profile, deleting your account.
begin;
select plan(31);

-- ---------------------------------------------------------------------------
-- Test helpers
-- ---------------------------------------------------------------------------
create function pg_temp.new_user(p_email text) returns uuid language sql as $$
  insert into auth.users (id, email, aud, role)
  values (gen_random_uuid(), p_email, 'authenticated', 'authenticated')
  returning id
$$;

-- Act as a signed-in user (or signed out with null).
create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  reset role;
  if p_uid is null then
    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'anon', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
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
grant execute on all functions in schema pg_temp to anon, authenticated;
grant all on ids to anon, authenticated;

create function pg_temp.sees(p_k text) returns int language sql as $$
  select count(*)::int from public.profiles where id = (select v from ids where k = p_k)
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('alice', pg_temp.new_user('alice@test.local')),
  ('bob',   pg_temp.new_user('bob@test.local')),
  ('carol', pg_temp.new_user('carol@test.local')),
  ('dave',  pg_temp.new_user('dave@test.local')),
  ('lsu',   (select id from public.campuses where slug = 'lsu'));

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass),
  'RLS is enabled on profiles');
select hasnt_column('public', 'profiles', 'birth_date', 'birth date is never stored');
select hasnt_table('public', 'groups', 'crews are gone');
select hasnt_table('public', 'group_members', 'crew memberships are gone');

-- ---------------------------------------------------------------------------
-- Signup and the 18+ gate
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('alice'));

select throws_ok(
  format($$select public.complete_signup('Alice', (current_date - interval '17 years')::date, %L)$$, pg_temp.id('lsu')),
  '22023', 'age_requirement_not_met', 'under-18 signup is rejected');
select throws_ok(
  format($$select public.complete_signup('Alice', (current_date - interval '18 years' + interval '1 day')::date, %L)$$, pg_temp.id('lsu')),
  '22023', 'age_requirement_not_met', 'one day short of 18 is rejected');
select throws_ok(
  format($$select public.complete_signup('Alice', (current_date + 1), %L)$$, pg_temp.id('lsu')),
  '22023', 'invalid_birth_date', 'future birth date is rejected');
select throws_ok(
  $$select public.complete_signup('Alice', date '2000-01-01', gen_random_uuid())$$,
  '22023', 'invalid_campus', 'unknown campus is rejected');
select lives_ok(
  format($$select public.complete_signup('Alice', (current_date - interval '18 years')::date, %L)$$, pg_temp.id('lsu')),
  'exactly 18 today can sign up');
select throws_ok(
  format($$select public.complete_signup('Alice again', date '2000-01-01', %L)$$, pg_temp.id('lsu')),
  '23505', 'profile_already_exists', 'cannot sign up twice');
select throws_ok(
  $$insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
    values (auth.uid(), 'x', (select id from public.campuses limit 1), now())$$,
  '42501', null, 'cannot insert a profile directly (skipping the age gate)');
select throws_ok(
  $$update public.profiles set age_confirmed_at = now() where id = auth.uid()$$,
  '42501', null, 'cannot update profile columns directly');
select is((select display_name from public.profiles where id = auth.uid()), 'Alice', 'can read own profile');
select lives_ok(format($$select public.update_profile('  Ali  ', %L)$$, pg_temp.id('lsu')), 'can update own name');
select is((select display_name from public.profiles where id = auth.uid()), 'Ali', 'name is trimmed');

select pg_temp.as_user(pg_temp.id('bob'));
select throws_ok($$select public.create_night('x', null, now(), now() + interval '2 hours')$$,
  '42501', 'profile_required', 'cannot create a night before finishing signup');
select public.complete_signup('Bob', date '2001-05-05', pg_temp.id('lsu'));
select pg_temp.as_user(pg_temp.id('carol'));
select public.complete_signup('Carol', date '2002-02-02', pg_temp.id('lsu'));
select pg_temp.as_user(pg_temp.id('dave'));
select public.complete_signup('Dave', date '2003-03-03', pg_temp.id('lsu'));

-- ---------------------------------------------------------------------------
-- Who can see your profile
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('bob'));
select is(pg_temp.sees('alice'), 0, 'strangers cannot see each other''s profiles');

-- Alice hosts a night; Bob joins with her code. Carol is invited by Bob (needs approval).
select pg_temp.as_user(pg_temp.id('alice'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '4 hours')).id;
create temp table codes (k text primary key, c text);
grant all on codes to authenticated;
insert into codes select 'alice', public.my_invite_code(pg_temp.id('n'));
select pg_temp.as_user(pg_temp.id('bob'));
select public.join_with_code((select c from codes where k = 'alice'));
select is(pg_temp.sees('alice'), 1, 'people in the same night see each other');
select pg_temp.as_user(pg_temp.id('alice'));
select is(pg_temp.sees('bob'), 1, '…both ways');
select is(pg_temp.sees('carol'), 0, 'not someone you have no link to');

-- Friend requests make names visible to both sides.
select pg_temp.as_user(pg_temp.id('bob'));
select public.send_friend_request(pg_temp.id('alice'));
select pg_temp.as_user(pg_temp.id('alice'));
select public.respond_to_friend_request(pg_temp.id('bob'), true);

-- Removed people stop seeing the night's people (unless linked another way).
select pg_temp.as_user(pg_temp.id('dave'));
select public.join_with_code((select c from codes where k = 'alice'));
select is(pg_temp.sees('alice'), 1, 'Dave joined and sees Alice');
select pg_temp.as_user(pg_temp.id('alice'));
select public.remove_participant(pg_temp.id('n'), pg_temp.id('dave'));
select pg_temp.as_user(pg_temp.id('dave'));
select is(pg_temp.sees('alice'), 0, 'after being removed, Dave no longer sees Alice');
select is(pg_temp.sees('bob'), 0, '…or anyone else in that night');

select pg_temp.as_user(null);
select throws_ok($$select count(*) from public.profiles$$, '42501', null, 'signed-out users cannot read profiles');
select throws_ok($$select public.create_night('x', null, now(), now() + interval '1 hour')$$,
  '42501', null, 'signed-out users cannot call night functions');

-- ---------------------------------------------------------------------------
-- Deleting your account
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('alice'));
select lives_ok($$select public.delete_my_account()$$, 'user can delete their account');
select pg_temp.as_admin();
select is((select count(*)::int from auth.users where id = pg_temp.id('alice')), 0, 'auth user is gone');
select is((select count(*)::int from public.profiles where id = pg_temp.id('alice')), 0, 'profile is gone');
select is((select count(*)::int from public.session_participants where user_id = pg_temp.id('alice')), 0,
  'night memberships are gone');
select is((select count(*)::int from public.friendships
           where requester_id = pg_temp.id('alice') or addressee_id = pg_temp.id('alice')), 0,
  'friendships are gone');
select is((select user_id from public.session_participants
           where session_id = pg_temp.id('n') and role = 'host' and left_at is null), pg_temp.id('bob'),
  'the night they hosted passes to someone still in it');

select * from finish();
rollback;
