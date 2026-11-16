-- Push delivery (M4 step 3): tokens, who gets which push, Expo's answers, retries.
-- Requests are only queued inside this transaction and rolled back, so nothing is sent.
begin;
select plan(38);

-- ---------------------------------------------------------------------------
-- Helpers (same as check_ins.test.sql)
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

-- The alert of one kind about someone, to someone.
create function pg_temp.alert(p_to text, p_about text, p_kind text) returns uuid language sql as $$
  select id from public.notifications
  where recipient_id = pg_temp.id(p_to) and subject_id = pg_temp.id(p_about) and kind = p_kind
$$;
create function pg_temp.tok(p text) returns text language sql immutable as $$
  select 'ExponentPushToken[' || p || ']'
$$;
create function pg_temp.ok_ticket() returns text language sql immutable as $$
  select '{"data":[{"status":"ok","id":"r1"}]}'
$$;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('a',    pg_temp.new_user('a@test.local')),
  ('b',    pg_temp.new_user('b@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), pg_temp.id('lsu'), now() from ids where k <> 'lsu';

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n'), v from ids where k in ('a', 'b');
select pg_temp.as_user(pg_temp.id('host'));
select public.start_session(pg_temp.id('n'));

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select pg_temp.as_admin();
select ok((select relrowsecurity from pg_class where oid = 'public.push_tokens'::regclass),
  'RLS is enabled on push_tokens');
select is((select count(*)::int from cron.job where jobname = 'send-pushes'), 1,
  'pushes are sent by the server every minute');

-- ---------------------------------------------------------------------------
-- Registering phones
-- ---------------------------------------------------------------------------
select pg_temp.as_user(null);
select throws_ok($$select public.register_push_token('ExponentPushToken[anon1]')$$,
  '42501', null, 'signed-out people can''t register a phone');

select pg_temp.as_user(pg_temp.id('host'));
select throws_ok($$select public.register_push_token('not a token')$$,
  '22023', 'invalid_push_token', 'only Expo push tokens are accepted');
select lives_ok($$select public.register_push_token(pg_temp.tok('host1'))$$, 'the host registers a phone');
select lives_ok($$select public.register_push_token(pg_temp.tok('host1'))$$, 'registering again is fine');
select is((select count(*)::int from public.push_tokens), 1, 'you see your own phone');

select pg_temp.as_user(pg_temp.id('a'));
select is((select count(*)::int from public.push_tokens), 0, 'you can''t see anyone else''s phones');
select throws_ok($$insert into public.push_tokens (token, user_id) values (pg_temp.tok('x'), pg_temp.id('a'))$$,
  '42501', null, 'phones are only added through register_push_token');
select public.unregister_push_token(pg_temp.tok('host1'));
select pg_temp.as_admin();
select is((select count(*)::int from public.push_tokens where token = pg_temp.tok('host1')), 1,
  'you can''t unregister someone else''s phone');

-- a's phone is signed in as b first, then a: it moves to a.
select pg_temp.as_user(pg_temp.id('b'));
select public.register_push_token(pg_temp.tok('shared'));
select pg_temp.as_user(pg_temp.id('a'));
select public.register_push_token(pg_temp.tok('shared'), true);
select pg_temp.as_admin();
select is((select user_id from public.push_tokens where token = pg_temp.tok('shared')), pg_temp.id('a'),
  'a phone that signs in as someone else moves to them');
select is((select local_reminders from public.push_tokens where token = pg_temp.tok('shared')), true,
  '…and remembers that it schedules its own reminders');

-- Keeps your 5 most recent phones.
select pg_temp.as_user(pg_temp.id('b'));
select public.register_push_token(pg_temp.tok('b' || i)) from generate_series(1, 6) as i;
select pg_temp.as_admin();
select is((select count(*)::int from public.push_tokens where user_id = pg_temp.id('b')), 5,
  'only your 5 most recent phones are kept');

select pg_temp.as_user(pg_temp.id('b'));
select public.unregister_push_token(pg_temp.tok('b' || i)) from generate_series(1, 6) as i;
select is((select count(*)::int from public.push_tokens), 0, 'signing out unregisters your phone');
select public.register_push_token(pg_temp.tok('b7'));

-- ---------------------------------------------------------------------------
-- What gets sent
-- ---------------------------------------------------------------------------
-- a missed a check-in 11 minutes ago: a gets a louder reminder, host and b are told.
select pg_temp.as_admin();
update public.session_participants set check_in_due_at = now() - interval '11 minutes', check_in_stage = 0
where session_id = pg_temp.id('n') and user_id = pg_temp.id('a');
select private.process_check_ins();

select is(private.push_message(pg_temp.alert('host', 'a', 'check_in_missed')) ->> 'title', 'A missed a check-in',
  'the night is told who missed it');
select is(private.push_message(pg_temp.alert('host', 'a', 'check_in_missed')) ->> 'body', 'Open Friday to check on them.',
  '…and which night');
select is(private.push_message(pg_temp.alert('host', 'a', 'check_in_missed')) ->> 'interruptionLevel', 'time-sensitive',
  'missed check-ins are time sensitive');
select is(private.push_message(pg_temp.alert('host', 'a', 'check_in_missed')) -> 'data' ->> 'sessionId',
  pg_temp.id('n')::text, 'tapping it opens the night');
select ok(not (private.push_message(pg_temp.alert('host', 'a', 'check_in_missed')) ?| array['lat', 'lng', 'location']),
  'no location in the push');
select is(private.push_message(pg_temp.alert('a', 'a', 'check_in_urgent')) ->> 'body',
  'Your night has been told. Check in to let them know you’re OK.', 'the louder reminder says the night was told');

select is(private.send_pushes(), 2, 'host and b are pushed');
select ok((select push_request_id is not null and push_attempts = 1 and push_tokens = array[pg_temp.tok('host1')]
           from public.notifications where id = pg_temp.alert('host', 'a', 'check_in_missed')),
  'the host''s alert is in flight to the host''s phone');
select ok((select push_request_id is null from public.notifications where id = pg_temp.alert('a', 'a', 'check_in_urgent')),
  'a''s phone schedules its own reminders, so it isn''t pushed a duplicate');
select is(private.send_pushes(), 0, 'running again sends nothing while requests are in flight');

-- ---------------------------------------------------------------------------
-- Expo's answers
-- ---------------------------------------------------------------------------
select private.apply_push_result(pg_temp.alert('host', 'a', 'check_in_missed'), 200, pg_temp.ok_ticket(), null);
select ok((select delivered_at is not null and push_request_id is null
           from public.notifications where id = pg_temp.alert('host', 'a', 'check_in_missed')),
  '"ok" marks the alert delivered');
select private.apply_push_result(pg_temp.alert('host', 'a', 'check_in_missed'), 500, null, null);
select ok((select delivered_at is not null from public.notifications where id = pg_temp.alert('host', 'a', 'check_in_missed')),
  'a late answer can''t undo a delivery');

-- b's push fails on the server side: retried next run.
select private.apply_push_result(pg_temp.alert('b', 'a', 'check_in_missed'), 503, 'oops', null);
select ok((select delivered_at is null and push_request_id is null and push_last_error = 'http_503'
           from public.notifications where id = pg_temp.alert('b', 'a', 'check_in_missed')),
  'a failed request is recorded and released');
select is(private.send_pushes(), 1, 'and sent again on the next run');
select private.apply_push_result(pg_temp.alert('b', 'a', 'check_in_missed'), null, null, 'Timeout of 10000 ms reached');
select is((select push_last_error from public.notifications where id = pg_temp.alert('b', 'a', 'check_in_missed')),
  'Timeout of 10000 ms reached', 'timeouts are retried too');
select is(private.send_pushes(), 1, 'third try');
select private.apply_push_result(pg_temp.alert('b', 'a', 'check_in_missed'), 200, 'not json', null);
select is((select push_last_error from public.notifications where id = pg_temp.alert('b', 'a', 'check_in_missed')),
  'bad_response', 'a garbled answer counts as a failure');
select is(private.send_pushes(), 0, 'after 3 tries it stops');

-- A dead phone is forgotten.
select pg_temp.as_user(pg_temp.id('a'));
select public.check_in(pg_temp.id('n'));   -- tells the night a is OK
select pg_temp.as_admin();
select is(private.push_message(pg_temp.alert('host', 'a', 'check_in_ok')) ->> 'title', 'A is OK',
  'checking in late tells the night you''re OK');
select is(private.push_message(pg_temp.alert('host', 'a', 'check_in_ok')) ->> 'collapseId',
  private.push_message(pg_temp.alert('host', 'a', 'check_in_missed')) ->> 'collapseId',
  '"is OK" replaces "missed a check-in" on the lock screen');
select is(private.send_pushes(), 2, 'the OK goes to host and b');
select private.apply_push_result(pg_temp.alert('host', 'a', 'check_in_ok'), 200,
  '{"data":[{"status":"error","message":"gone","details":{"error":"DeviceNotRegistered"}}]}', null);
select is((select count(*)::int from public.push_tokens where token = pg_temp.tok('host1')), 0,
  'DeviceNotRegistered deletes that phone');
select ok((select delivered_at is null from public.notifications where id = pg_temp.alert('host', 'a', 'check_in_ok')),
  '…and the alert isn''t counted as delivered');

-- Old alerts aren't sent.
update public.notifications set created_at = now() - interval '31 minutes', push_request_id = null
where id = pg_temp.alert('b', 'a', 'check_in_ok');
select is(private.send_pushes(), 0, 'alerts older than 30 minutes are dropped');

select * from finish();
rollback;
