-- Designated drivers, review fixes (20261127010000_dd_gaps.sql):
-- a rider taken out of a car is told, and nobody is left behind without "Leaving soon" first.
begin;
select plan(12);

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
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('maya', pg_temp.new_user('maya@test.local')),
  ('ana',  pg_temp.new_user('ana@test.local')),
  ('bo',   pg_temp.new_user('bo@test.local')),
  ('cy',   pg_temp.new_user('cy@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), pg_temp.id('lsu'), now() from ids where k <> 'lsu';

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select public.start_session(pg_temp.id('n'));
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n'), v from ids where k in ('maya', 'ana', 'bo', 'cy');

-- Maya drives Ana and Bo.
select pg_temp.as_user(pg_temp.id('maya'));
select public.offer_to_drive(pg_temp.id('n'), 3);
select public.add_rider(pg_temp.id('n'), pg_temp.id('ana'));
select public.add_rider(pg_temp.id('n'), pg_temp.id('bo'));

-- ---------------------------------------------------------------------------
-- A rider taken out of the car is told
-- ---------------------------------------------------------------------------
select public.remove_rider(pg_temp.id('n'), pg_temp.id('ana'));
select ok(pg_temp.rider('ana') is null, 'Maya takes Ana out of her car');
select is(pg_temp.alerts_to('ana', 'dd_removed'), 1, 'Ana is told');
select is(pg_temp.push('ana', 'maya', 'dd_removed') ->> 'title', 'You’re no longer in Maya’s car', 'the push says whose car');
select is(pg_temp.push('ana', 'maya', 'dd_removed') ->> 'interruptionLevel', 'time-sensitive', '…and can break through Focus');

select public.remove_rider(pg_temp.id('n'), pg_temp.id('cy'));
select is(pg_temp.alerts_to('cy', 'dd_removed'), 0, 'removing someone who isn''t in your car tells nobody');

select public.add_rider(pg_temp.id('n'), pg_temp.id('ana'));
select ok(pg_temp.push('ana', 'maya', 'dd_removed') is null, 'put back before it sends: no push');

select public.leaving_soon(pg_temp.id('n'));
select public.remove_rider(pg_temp.id('n'), pg_temp.id('bo'));
select is(pg_temp.alerts_to('bo', 'dd_leaving'), 0, 'a "leaving soon" that hasn''t gone out is dropped');
select is(pg_temp.alerts_to('bo', 'dd_removed'), 1, '…and replaced by "no longer in the car"');

-- ---------------------------------------------------------------------------
-- Nobody left behind without "Leaving soon" first
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('host'));
select public.offer_to_drive(pg_temp.id('n'), 2);
select public.add_rider(pg_temp.id('n'), pg_temp.id('cy'));
select throws_ok(format('select public.start_driving(%L, now() + interval ''30 minutes'', true)', pg_temp.id('n')),
  '22023', 'say_leaving_first', 'can''t leave someone behind who never got "leaving soon"');
select ok((pg_temp.rider('cy')).left_behind_at is null, 'Cy still has the seat');

select public.in_the_car(pg_temp.id('n'), pg_temp.id('cy'));
select lives_ok(format('select public.start_driving(%L, now() + interval ''30 minutes'')', pg_temp.id('n')),
  'with everyone in, a driver can start driving without "leaving soon"');
select is((pg_temp.driver('host')).status, 'driving', 'Host is driving');

select * from finish();
rollback;
