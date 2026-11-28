-- Your phone number for SOS calls: you manage your own; others get it only for your open SOS
-- in a night they're in. Push requests are queued inside this transaction and rolled back.
begin;
select plan(17);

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

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('a',    pg_temp.new_user('a@test.local')),     -- in the night, sends the SOS
  ('b',    pg_temp.new_user('b@test.local')),     -- in the night, calls a
  ('out',  pg_temp.new_user('out@test.local')),   -- not in the night
  ('s1', gen_random_uuid()), ('s2', gen_random_uuid());
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), (select id from public.campuses where slug = 'lsu'), now()
  from ids where k in ('host', 'a', 'b', 'out');

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select public.start_session(pg_temp.id('n'));
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n'), v from ids where k in ('a', 'b');

-- ---------------------------------------------------------------------------
-- Your own number
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select is(public.my_phone(), null, 'no number to start with');
select throws_ok($$select public.set_my_phone('225-555-0123')$$, '22023', 'invalid_phone', 'must be +1 format');
select throws_ok($$select public.set_my_phone('+11255550123')$$, '22023', 'invalid_phone', 'area code cannot start with 1');
select lives_ok($$select public.set_my_phone('+12255550123')$$, 'can set a number');
select is(public.my_phone(), '+12255550123', 'reads it back');
select throws_ok($$select * from private.user_phones$$, '42501', null, 'cannot read the table directly');

-- ---------------------------------------------------------------------------
-- Others, during an SOS
-- ---------------------------------------------------------------------------
select public.send_sos(pg_temp.id('s1'), pg_temp.id('n'));

select pg_temp.as_user(pg_temp.id('b'));
select is(public.my_phone(), null, 'my_phone only ever returns your own');
select is(public.sos_caller_phone(pg_temp.id('s1')), '+12255550123', 'someone in the night gets the sender''s number');

select pg_temp.as_user(pg_temp.id('a'));
select throws_ok(format('select public.sos_caller_phone(%L)', pg_temp.id('s1')),
  '42501', 'not_allowed', 'not for your own SOS');

select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format('select public.sos_caller_phone(%L)', pg_temp.id('s1')),
  '42501', 'not_allowed', 'someone outside the night cannot get it');
select throws_ok(format('select public.sos_caller_phone(%L)', gen_random_uuid()),
  '42501', 'not_allowed', 'an unknown SOS reveals nothing');

-- Once it's over, the number is no longer shared.
select pg_temp.as_user(pg_temp.id('a'));
select public.resolve_sos(pg_temp.id('s1'), 'resolved');
select pg_temp.as_user(pg_temp.id('b'));
select throws_ok(format('select public.sos_caller_phone(%L)', pg_temp.id('s1')),
  '22023', 'sos_not_active', 'not after the SOS is resolved');

-- No number set: null, so the app can say so.
select pg_temp.as_user(pg_temp.id('a'));
select lives_ok($$select public.set_my_phone('  ')$$, 'blank clears it');
select is(public.my_phone(), null, 'cleared');
select public.send_sos(pg_temp.id('s2'), pg_temp.id('n'));
select pg_temp.as_user(pg_temp.id('b'));
select is(public.sos_caller_phone(pg_temp.id('s2')), null, 'null when the sender has no number');

-- Leaving the night ends access.
select pg_temp.as_admin();
update public.session_participants set left_at = now()
  where session_id = pg_temp.id('n') and user_id = pg_temp.id('b');
select pg_temp.as_user(pg_temp.id('b'));
select throws_ok(format('select public.sos_caller_phone(%L)', pg_temp.id('s2')),
  '42501', 'not_allowed', 'not after you leave the night');

-- Deleting your account deletes your number.
select pg_temp.as_admin();
insert into private.user_phones (user_id, phone) values (pg_temp.id('out'), '+12255550199');
delete from auth.users where id = pg_temp.id('out');
select is((select count(*)::int from private.user_phones where user_id = pg_temp.id('out')), 0,
  'account deletion removes the number');

select * from finish();
rollback;
