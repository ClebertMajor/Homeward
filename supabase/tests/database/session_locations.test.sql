-- Location sharing (M3): who can read, sharing states, and deletion on every exit path.
begin;
select plan(53);

-- ---------------------------------------------------------------------------
-- Helpers (same as plans_sessions.test.sql)
-- ---------------------------------------------------------------------------
create function pg_temp.new_user(p_email text) returns uuid language sql as $$
  insert into auth.users (id, email, aud, role)
  values (gen_random_uuid(), p_email, 'authenticated', 'authenticated')
  returning id
$$;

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

-- Read as admin (bypasses RLS): how many points are stored, and someone's sharing state.
create function pg_temp.stored(p_session text) returns int language sql security definer as $$
  select count(*)::int from public.session_locations
  where session_id = (select v from ids where k = p_session)
$$;
create function pg_temp.stored_for(p_user text) returns int language sql security definer as $$
  select count(*)::int from public.session_locations
  where user_id = (select v from ids where k = p_user)
$$;
create function pg_temp.sharing(p_session text, p_user text) returns text language sql security definer as $$
  select location_sharing from public.session_participants
  where session_id = (select v from ids where k = p_session)
    and user_id = (select v from ids where k = p_user)
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Shorthands for the calls under test.
create function pg_temp.share(p_session text, p_state text) returns text language sql as $$
  select public.set_location_sharing((select v from ids where k = p_session), p_state)
$$;
create function pg_temp.send(p_session text, p_age interval, p_lat double precision default 30.4133)
returns boolean language sql as $$
  select public.update_my_location((select v from ids where k = p_session),
    p_lat, -91.1800, 12::real, now() - p_age)
$$;
-- Points visible to the current user in a session (through RLS).
create function pg_temp.visible(p_session text) returns int language sql as $$
  select count(*)::int from public.session_locations
  where session_id = (select v from ids where k = p_session)
$$;
create function pg_temp.visible_of(p_session text, p_user text) returns int language sql as $$
  select count(*)::int from public.session_locations
  where session_id = (select v from ids where k = p_session)
    and user_id = (select v from ids where k = p_user)
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- People: owner (host), two who join, one who is only invited, an outsider with their own night.
insert into ids values
  ('owner', pg_temp.new_user('owner@test.local')),
  ('m1',    pg_temp.new_user('m1@test.local')),
  ('m2',    pg_temp.new_user('m2@test.local')),
  ('m3',    pg_temp.new_user('m3@test.local')),
  ('out',   pg_temp.new_user('out@test.local')),
  ('lsu',   (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, k, pg_temp.id('lsu'), now() from ids where k <> 'lsu';

select pg_temp.as_user(pg_temp.id('out'));
insert into ids select 's_out', (public.create_night('Their night', null, now(), now() + interval '4 hours')).id;
select public.start_session(pg_temp.id('s_out'));

-- Tonight: owner hosts and starts; m1 and m2 join with the owner's code. m3 is a friend
-- the owner invited, who hasn't accepted.
create temp table codes (k text primary key, c text);
grant all on codes to authenticated;
select pg_temp.as_user(pg_temp.id('owner'));
insert into ids select 's', (public.create_night('Friday', 'Tigerland', now(), now() + interval '5 hours')).id;
select public.start_session(pg_temp.id('s'));
insert into codes select 'owner', public.my_invite_code(pg_temp.id('s'));
select pg_temp.as_admin();
insert into public.friendships (requester_id, addressee_id, status)
  values (pg_temp.id('owner'), pg_temp.id('m3'), 'accepted');
select pg_temp.as_user(pg_temp.id('owner'));
select public.invite_friends(pg_temp.id('s'), array[pg_temp.id('m3')]);
select pg_temp.as_user(pg_temp.id('m1'));
select public.join_with_code((select c from codes where k = 'owner'));
select pg_temp.as_user(pg_temp.id('m2'));
select public.join_with_code((select c from codes where k = 'owner'));

-- ---------------------------------------------------------------------------
-- Schema and direct access
-- ---------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.session_locations'::regclass),
  'RLS is enabled on session_locations');
select is(pg_temp.sharing('s', 'm1'), 'off', 'sharing is off by default');

select pg_temp.as_user(pg_temp.id('m1'));
select throws_ok(
  format($$insert into public.session_locations (session_id, user_id, latitude, longitude, recorded_at)
           values (%L, %L, 30, -91, now())$$, pg_temp.id('s'), pg_temp.id('m1')),
  '42501', null, 'cannot insert locations directly');
select throws_ok(
  format($$update public.session_participants set location_sharing = 'sharing' where session_id = %L$$, pg_temp.id('s')),
  '42501', null, 'cannot change sharing state directly');

-- ---------------------------------------------------------------------------
-- Turning sharing on
-- ---------------------------------------------------------------------------
select throws_ok($$select pg_temp.send('s', '0 minutes')$$,
  '42501', 'not_sharing', 'cannot send a location before opting in');
select throws_ok($$select pg_temp.share('s', 'everyone')$$,
  '22023', 'invalid_sharing_state', 'unknown sharing state is rejected');

select pg_temp.as_user(pg_temp.id('m3'));
select throws_ok($$select pg_temp.share('s', 'sharing')$$,
  '42501', 'not_allowed', 'someone who is only invited cannot share');
select pg_temp.as_user(pg_temp.id('out'));
select throws_ok($$select pg_temp.share('s', 'sharing')$$,
  '42501', 'not_allowed', 'an outsider cannot share into someone else''s night');

select pg_temp.as_user(pg_temp.id('m1'));
select is(pg_temp.share('s', 'sharing'), 'sharing', 'a participant can opt in');
select is(pg_temp.share('s', 'sharing'), 'sharing', 'opting in twice is harmless');
select is(pg_temp.send('s', '2 minutes'), true, 'a sharing participant can send a location');
select is(pg_temp.send('s', '5 minutes', 1.0), false, 'an older point is ignored');
select is((select latitude from public.session_locations where user_id = pg_temp.id('m1')), 30.4133::double precision,
  'the stored point was not moved backwards');
select is(pg_temp.send('s', '1 minute'), true, 'a newer point replaces the old one');
select is(pg_temp.stored('s'), 1, 'only one point per person is kept (no history)');

select throws_ok($$select pg_temp.send('s', '0 minutes', 91)$$,
  '22023', 'invalid_location', 'latitude out of range is rejected');
select throws_ok($$select pg_temp.send('s', '0 minutes', 'NaN'::double precision)$$,
  '22023', 'invalid_location', 'NaN latitude is rejected');
select throws_ok($$select pg_temp.send('s', '-5 minutes')$$,
  '22023', 'invalid_location', 'a point from the future is rejected');
select throws_ok($$select pg_temp.send('s', '20 minutes')$$,
  '22023', 'invalid_location', 'a stale point is rejected');

-- ---------------------------------------------------------------------------
-- Who can read
-- ---------------------------------------------------------------------------
select is(pg_temp.visible_of('s', 'm1'), 1, 'you can see your own point');
select pg_temp.as_user(pg_temp.id('m2'));
select is(pg_temp.visible_of('s', 'm1'), 1, 'a participant can see a sharing participant');
select pg_temp.as_user(pg_temp.id('owner'));
select is(pg_temp.visible_of('s', 'm1'), 1, 'a participant who is not sharing can still see others');
select throws_ok($$select pg_temp.send('s', '0 minutes')$$,
  '42501', 'not_sharing', 'a participant who is not sharing cannot send');
select pg_temp.as_user(pg_temp.id('m3'));
select is(pg_temp.visible('s'), 0, 'someone who is only invited sees no locations');
select pg_temp.as_user(pg_temp.id('out'));
select is(pg_temp.visible('s'), 0, 'a non-member cannot read this session''s locations');
select pg_temp.as_user(null);
select throws_ok($$select count(*) from public.session_locations$$,
  '42501', null, 'signed-out users cannot read locations');

-- The outsider shares in their own night; nobody in ours can see it.
select pg_temp.as_user(pg_temp.id('out'));
select pg_temp.share('s_out', 'sharing');
select pg_temp.send('s_out', '0 minutes');
select pg_temp.as_user(pg_temp.id('m1'));
select is(pg_temp.visible('s_out'), 0, 'another night''s locations are invisible');

-- ---------------------------------------------------------------------------
-- Pause and turn off
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('m1'));
select is(pg_temp.share('s', 'paused'), 'paused', 'a sharer can pause');
select is(pg_temp.stored_for('m1'), 0, 'pausing deletes your stored point');
select throws_ok($$select pg_temp.send('s', '0 minutes')$$,
  '42501', 'not_sharing', 'cannot send while paused');
select pg_temp.as_user(pg_temp.id('m2'));
select is((select location_sharing from public.session_participants
           where session_id = pg_temp.id('s') and user_id = pg_temp.id('m1')), 'paused',
  'the group can see that you paused');

select pg_temp.as_user(pg_temp.id('m1'));
select pg_temp.share('s', 'sharing');
select pg_temp.send('s', '0 minutes');
select is(pg_temp.share('s', 'off'), 'off', 'a sharer can turn sharing off');
select is(pg_temp.stored_for('m1'), 0, 'turning off deletes your stored point');

-- Readers who leave lose access.
select pg_temp.share('s', 'sharing');
select pg_temp.send('s', '0 minutes');
select pg_temp.as_user(pg_temp.id('m2'));
select public.leave_session(pg_temp.id('s'));
select is(pg_temp.visible_of('s', 'm1'), 0, 'after leaving the session you can no longer see others');
select public.join_with_code((select c from codes where k = 'owner'));
select is(pg_temp.visible_of('s', 'm1'), 1, 'rejoining restores your view of others');

-- ---------------------------------------------------------------------------
-- Leaving deletes your point
-- ---------------------------------------------------------------------------
select pg_temp.share('s', 'sharing');
select pg_temp.send('s', '0 minutes');
select public.leave_session(pg_temp.id('s'));
select is(pg_temp.stored_for('m2'), 0, 'leaving the session deletes your point');
select is(pg_temp.sharing('s', 'm2'), 'off', 'leaving the session turns sharing off');
select public.join_with_code((select c from codes where k = 'owner'));
select is(pg_temp.sharing('s', 'm2'), 'off', 'rejoining does not turn sharing back on');

select pg_temp.share('s', 'sharing');
select pg_temp.send('s', '0 minutes');
select pg_temp.as_user(pg_temp.id('owner'));
select public.remove_participant(pg_temp.id('s'), pg_temp.id('m2'));
select is(pg_temp.stored_for('m2'), 0, 'being removed from the night deletes your point');
select pg_temp.as_user(pg_temp.id('m2'));
select is(pg_temp.visible('s'), 0, 'a removed person sees no locations');

-- ---------------------------------------------------------------------------
-- Stop sharing with everyone (one tap)
-- ---------------------------------------------------------------------------
-- m1 also hosts a second night. (Starting it is blocked while m1 is out, so the test
-- forces it live to check that "stop everywhere" covers every night.)
select pg_temp.as_user(pg_temp.id('m1'));
insert into ids select 's2', (public.create_night('Late', null, now(), now() + interval '3 hours')).id;
select pg_temp.as_admin();
update public.sessions set status = 'active', started_at = now(), auto_end_at = now() + interval '6 hours'
  where id = pg_temp.id('s2');
select pg_temp.as_user(pg_temp.id('m1'));
select pg_temp.share('s2', 'sharing');
select pg_temp.send('s2', '0 minutes');
select pg_temp.share('s', 'sharing');
select pg_temp.send('s', '0 minutes');
select is(pg_temp.stored_for('m1'), 2, 'sharing in two sessions at once');
select is(public.stop_sharing_everywhere(), 2, 'stop sharing with everyone turns off both sessions');
select is(pg_temp.stored_for('m1'), 0, 'every stored point is deleted');
select is(pg_temp.sharing('s2', 'm1'), 'off', 'sharing is off in the other session too');
select is(public.stop_sharing_everywhere(), 0, 'stopping again is harmless');

-- ---------------------------------------------------------------------------
-- Session end deletes everything
-- ---------------------------------------------------------------------------
select pg_temp.share('s', 'sharing');
select pg_temp.send('s', '0 minutes');
select pg_temp.as_user(pg_temp.id('owner'));
select pg_temp.share('s', 'sharing');
select pg_temp.send('s', '0 minutes');
select is(pg_temp.stored('s'), 2, 'two people sharing before the end');
select public.end_session(pg_temp.id('s'));
select is(pg_temp.stored('s'), 0, 'ending the session deletes every location row');
select is((select count(*)::int from public.session_participants
           where session_id = pg_temp.id('s') and location_sharing <> 'off'), 0,
  'ending the session turns everyone''s sharing off');
select throws_ok($$select pg_temp.share('s', 'sharing')$$,
  '22023', 'session_not_active', 'cannot start sharing in an ended session');
select is(pg_temp.share('s', 'off'), 'off', 'turning off after the end still works');

-- Auto-end (server timer) deletes too.
select pg_temp.as_user(pg_temp.id('m1'));
select pg_temp.share('s2', 'sharing');
select pg_temp.send('s2', '0 minutes');
select pg_temp.as_admin();
update public.sessions set auto_end_at = now() - interval '1 minute' where id = pg_temp.id('s2');
select private.end_expired_sessions();
select is(pg_temp.stored('s2'), 0, 'auto-ending a forgotten session deletes its locations');

-- Account deletion deletes your point.
select is(pg_temp.stored('s_out'), 1, 'the outsider is still sharing');
delete from auth.users where id = pg_temp.id('out');
select is(pg_temp.stored_for('out'), 0, 'deleting your account deletes your point');

select * from finish();
rollback;
