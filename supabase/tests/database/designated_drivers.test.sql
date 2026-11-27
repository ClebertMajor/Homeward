-- Designated drivers: seats, "I'm in the car", the 10-minute pickup alert, leaving someone
-- behind, the handoff to heading home, stepping down, and cleanup.
-- The core promise: nobody is left behind without the night being told.
begin;
select plan(61);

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
grant execute on all functions in schema pg_temp to anon, authenticated;
grant all on ids to anon, authenticated;

-- Admin reads (bypass RLS).
create function pg_temp.alerts(p_about text, p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where subject_id = (select v from ids where k = p_about) and kind = p_kind
$$;
create function pg_temp.alerts_to(p_to text, p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where recipient_id = (select v from ids where k = p_to) and kind = p_kind
$$;
create function pg_temp.push(p_to text, p_about text, p_kind text) returns jsonb language sql security definer as $$
  select private.push_message(id) from public.notifications
  where recipient_id = (select v from ids where k = p_to) and subject_id = (select v from ids where k = p_about)
    and kind = p_kind
  order by created_at desc limit 1
$$;
create function pg_temp.rider(p_u text) returns public.session_riders language sql security definer as $$
  select * from public.session_riders
  where session_id = (select v from ids where k = 'n') and rider_id = (select v from ids where k = p_u)
$$;
create function pg_temp.driver(p_u text) returns public.session_drivers language sql security definer as $$
  select * from public.session_drivers
  where session_id = (select v from ids where k = 'n') and user_id = (select v from ids where k = p_u)
$$;
create function pg_temp.me(p_u text) returns public.session_participants language sql security definer as $$
  select * from public.session_participants
  where session_id = (select v from ids where k = 'n') and user_id = (select v from ids where k = p_u)
$$;
create function pg_temp.pickups() returns int language sql security definer as $$
  select private.process_dd_pickups()
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('maya', pg_temp.new_user('maya@test.local')),  -- the designated driver
  ('ana',  pg_temp.new_user('ana@test.local')),
  ('bo',   pg_temp.new_user('bo@test.local')),
  ('sam',  pg_temp.new_user('sam@test.local')),
  ('cy',   pg_temp.new_user('cy@test.local')),
  ('out',  pg_temp.new_user('out@test.local')),   -- not in the night
  ('lsu',  (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), pg_temp.id('lsu'), now() from ids where k <> 'lsu';

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n'), v from ids where k in ('maya', 'ana', 'bo', 'sam', 'cy');

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.session_drivers'::regclass), 'RLS on session_drivers');
select ok((select relrowsecurity from pg_class where oid = 'public.session_riders'::regclass), 'RLS on session_riders');
select is((select count(*)::int from cron.job where jobname = 'process-dd-pickups'), 1,
  'the pickup check runs on the server every minute');

-- ---------------------------------------------------------------------------
-- Offering to drive (works on a planned night)
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('maya'));
select throws_ok(format('select public.offer_to_drive(%L, 0)', pg_temp.id('n')), '22023', 'invalid_seats',
  'a car needs at least one seat');
select throws_ok(format('select public.offer_to_drive(%L, 8)', pg_temp.id('n')), '22023', 'invalid_seats',
  'up to 7 seats');
select lives_ok(format('select public.offer_to_drive(%L, 3)', pg_temp.id('n')), 'Maya offers to drive, 3 seats');
select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format('select public.offer_to_drive(%L, 3)', pg_temp.id('n')), '42501', 'not_in_night',
  'only people in the night can drive for it');
select is((select count(*)::int from public.session_drivers), 0, 'outsiders can''t see the night''s drivers');
select pg_temp.as_user(pg_temp.id('ana'));
select is((select seats::int from public.session_drivers where user_id = pg_temp.id('maya')), 3,
  'people in the night see who''s driving and how many seats');

-- ---------------------------------------------------------------------------
-- Seats
-- ---------------------------------------------------------------------------
select lives_ok(format('select public.ride_with(%L, %L)', pg_temp.id('n'), pg_temp.id('maya')), 'Ana takes a seat');
select pg_temp.as_user(pg_temp.id('bo'));
select public.ride_with(pg_temp.id('n'), pg_temp.id('maya'));
select pg_temp.as_user(pg_temp.id('sam'));
select public.ride_with(pg_temp.id('n'), pg_temp.id('maya'));
select pg_temp.as_user(pg_temp.id('cy'));
select throws_ok(format('select public.ride_with(%L, %L)', pg_temp.id('n'), pg_temp.id('maya')), '22023', 'car_full',
  'no more riders than seats');
select throws_ok(format('select public.ride_with(%L, %L)', pg_temp.id('n'), pg_temp.id('ana')), '22023', 'not_a_driver',
  'you can only ride with a driver');

select pg_temp.as_user(pg_temp.id('maya'));
select throws_ok(format('select public.offer_to_drive(%L, 2)', pg_temp.id('n')), '22023', 'too_few_seats',
  'a driver can''t drop below the riders they have');
select throws_ok(format('select public.ride_with(%L, %L)', pg_temp.id('n'), pg_temp.id('maya')), '22023', 'you_are_driving',
  'a driver isn''t also a rider');
select pg_temp.as_user(pg_temp.id('ana'));
select throws_ok(format('select public.offer_to_drive(%L, 2)', pg_temp.id('n')), '22023', 'already_riding',
  'a rider isn''t also a driver');
select throws_ok(format('select public.add_rider(%L, %L)', pg_temp.id('n'), pg_temp.id('cy')), '42501', 'not_a_driver',
  'only a driver can add riders');

-- Sam gives up the seat; Maya adds Cy (the rider may not be able to do it themselves).
select pg_temp.as_user(pg_temp.id('sam'));
select public.leave_ride(pg_temp.id('n'));
select ok(pg_temp.rider('sam') is null, 'a rider can give up their seat');
select pg_temp.as_user(pg_temp.id('maya'));
select lives_ok(format('select public.add_rider(%L, %L)', pg_temp.id('n'), pg_temp.id('cy')), 'the driver can add a rider');
select is((select count(*)::int from public.session_riders where driver_id = pg_temp.id('maya')), 3,
  'the car has Ana, Bo and Cy');

-- ---------------------------------------------------------------------------
-- "Leaving soon" and "I'm in the car"
-- ---------------------------------------------------------------------------
select throws_ok(format('select public.leaving_soon(%L)', pg_temp.id('n')), '22023', 'session_not_active',
  '"Leaving soon" needs the night to be live');
select pg_temp.as_user(pg_temp.id('host'));
select public.start_session(pg_temp.id('n'));
select pg_temp.as_user(pg_temp.id('maya'));
select lives_ok(format('select public.leaving_soon(%L)', pg_temp.id('n')), 'Maya is leaving soon');
select is(pg_temp.alerts('maya', 'dd_leaving'), 3, 'each rider gets "leaving soon"');
select is(pg_temp.push('ana', 'maya', 'dd_leaving') ->> 'title', 'Maya is leaving soon', 'the push says who');
select is(pg_temp.push('ana', 'maya', 'dd_leaving') ->> 'interruptionLevel', 'time-sensitive',
  '…and can break through Focus');
select public.leaving_soon(pg_temp.id('n'));
select is(pg_temp.alerts('maya', 'dd_leaving'), 3, 'saying it twice doesn''t push twice');

select pg_temp.as_user(pg_temp.id('ana'));
select public.in_the_car(pg_temp.id('n'));
select ok((pg_temp.rider('ana')).in_car_at is not null and (pg_temp.rider('ana')).marked_by = pg_temp.id('ana'),
  'Ana taps "I''m in the car"');
select is(pg_temp.alerts_to('ana', 'dd_leaving'), 0, '…which clears her "leaving soon" if it hasn''t gone out');
select pg_temp.as_user(pg_temp.id('bo'));
select throws_ok(format('select public.in_the_car(%L, %L)', pg_temp.id('n'), pg_temp.id('cy')), '42501', 'not_allowed',
  'another rider can''t mark someone in');
select pg_temp.as_user(pg_temp.id('maya'));
select public.in_the_car(pg_temp.id('n'), pg_temp.id('bo'));
select ok((pg_temp.rider('bo')).marked_by = pg_temp.id('maya'), 'the driver can mark a rider in (phones die)');

-- ---------------------------------------------------------------------------
-- Nobody left behind: 10 minutes after "Leaving soon"
-- ---------------------------------------------------------------------------
select is(pg_temp.pickups(), 0, 'nothing happens in the first 10 minutes');
select pg_temp.as_admin();
update public.session_drivers set leaving_at = now() - interval '11 minutes'
where session_id = pg_temp.id('n') and user_id = pg_temp.id('maya');
select is(pg_temp.pickups(), 1, 'after 10 minutes, the rider who isn''t in the car is reported');
select is(pg_temp.alerts('cy', 'dd_not_in_car'), 5, 'the driver and everyone else in the night are told (not Cy)');
select is(pg_temp.push('maya', 'cy', 'dd_not_in_car') ->> 'title', 'Cy isn’t in your car yet', 'the driver''s push');
select is(pg_temp.push('host', 'cy', 'dd_not_in_car') ->> 'title', 'Cy isn’t in Maya’s car yet', 'everyone else''s push');
select is(pg_temp.pickups(), 0, 'only once');

-- ---------------------------------------------------------------------------
-- Start driving
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('maya'));
select throws_ok(format('select public.start_driving(%L, now() + interval ''30 minutes'')', pg_temp.id('n')),
  '22023', 'riders_not_in_car', 'can''t just drive off with someone not in the car');
select throws_ok(format('select public.start_driving(%L, now() + interval ''4 hours'', true)', pg_temp.id('n')),
  '22023', 'invalid_eta', 'the ETA is within 3 hours');
select lives_ok(format('select public.start_driving(%L, now() + interval ''30 minutes'', true)', pg_temp.id('n')),
  'Maya chooses to leave without Cy');
select ok((pg_temp.rider('cy')).left_behind_at is not null, 'Cy is marked left behind');
select is(pg_temp.alerts('cy', 'dd_left_behind'), 5, 'Cy and the rest of the night are told (not the driver)');
select is(pg_temp.push('cy', 'cy', 'dd_left_behind') ->> 'title', 'Maya left without you', 'Cy''s push');
select is(pg_temp.push('host', 'cy', 'dd_left_behind') ->> 'title', 'Cy isn’t in Maya’s car', 'everyone else''s push');
select is((pg_temp.driver('maya')).status, 'driving', 'Maya is driving');

select ok((pg_temp.me('ana')).home_travel = 'ride' and (pg_temp.me('ana')).home_eta is not null,
  'everyone in the car is heading home with the driver''s ETA');
select ok((pg_temp.me('maya')).home_travel = 'ride', '…and so is the driver');
select ok((pg_temp.me('cy')).home_eta is null, 'the rider left behind isn''t');
select ok((pg_temp.me('ana')).check_in_due_at is null, 'check-ins pause for people heading home');
select ok(pg_temp.push('host', 'ana', 'heading_home') ->> 'body' like 'Riding with Maya · home by about %',
  'the night sees "Riding with Maya"');

select pg_temp.as_user(pg_temp.id('ana'));
select throws_ok(format('select public.leave_ride(%L)', pg_temp.id('n')), '22023', 'already_driving',
  'once the car is on its way, riders are heading home');
select pg_temp.as_user(pg_temp.id('bo'));
select throws_ok(format('select public.stop_driving(%L, %L)', pg_temp.id('n'), pg_temp.id('maya')), '42501', 'not_allowed',
  'a member can''t remove a driver');
select pg_temp.as_user(pg_temp.id('maya'));
select throws_ok(format('select public.stop_driving(%L)', pg_temp.id('n')), '22023', 'already_driving',
  'a driver who''s on the way can''t step down');

-- ---------------------------------------------------------------------------
-- Another car for the person left behind; stepping down
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('host'));
select public.offer_to_drive(pg_temp.id('n'), 2);
select pg_temp.as_user(pg_temp.id('cy'));
select lives_ok(format('select public.ride_with(%L, %L)', pg_temp.id('n'), pg_temp.id('host')),
  'someone left behind can take a seat in another car');
select ok((pg_temp.rider('cy')).driver_id = pg_temp.id('host') and (pg_temp.rider('cy')).left_behind_at is null,
  '…with a fresh start');

select pg_temp.as_user(pg_temp.id('host'));
select public.stop_driving(pg_temp.id('n'));
select is(pg_temp.alerts('host', 'dd_cancelled'), 1, 'when a driver steps down, their riders are told');
select is(pg_temp.push('cy', 'host', 'dd_cancelled') ->> 'title', 'Host can’t drive anymore', '…by name');
select ok(pg_temp.rider('cy') is null, 'and their seats are freed');

-- Leaving the night as a driver who hasn't left yet does the same.
select pg_temp.as_user(pg_temp.id('cy'));
select public.offer_to_drive(pg_temp.id('n'), 2);
select pg_temp.as_user(pg_temp.id('sam'));
select public.ride_with(pg_temp.id('n'), pg_temp.id('cy'));
select pg_temp.as_user(pg_temp.id('cy'));
select public.leave_session(pg_temp.id('n'));
select is(pg_temp.alerts('cy', 'dd_cancelled'), 1, 'a driver leaving the night tells their riders');
select ok(pg_temp.driver('cy') is null and pg_temp.rider('sam') is null, '…and their car is gone');

-- ---------------------------------------------------------------------------
-- No direct writes; cleanup when the night ends
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('ana'));
select throws_ok(format('insert into public.session_drivers (session_id, user_id, seats) values (%L, %L, 4)',
    pg_temp.id('n'), pg_temp.id('ana')), '42501', null, 'cannot write drivers directly');
select throws_ok(format('update public.session_riders set in_car_at = now() where rider_id = %L', pg_temp.id('ana')),
  '42501', null, 'cannot write riders directly');

select pg_temp.as_user(pg_temp.id('host'));
select public.end_session(pg_temp.id('n'));
select pg_temp.as_admin();
select is((select count(*)::int from public.session_drivers where session_id = pg_temp.id('n'))
        + (select count(*)::int from public.session_riders where session_id = pg_temp.id('n')), 0,
  'ending the night deletes its cars and riders');

select * from finish();
rollback;
