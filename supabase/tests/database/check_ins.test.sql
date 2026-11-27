-- Check-ins (M4): timers, the escalation ladder, idempotency, snooze, opting out, cleanup.
begin;
select plan(63);

-- ---------------------------------------------------------------------------
-- Helpers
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

-- Admin reads (bypass RLS).
create function pg_temp.due(p_u text) returns timestamptz language sql security definer as $$
  select check_in_due_at from public.session_participants
  where session_id = (select v from ids where k = 'n') and user_id = (select v from ids where k = p_u)
$$;
create function pg_temp.stage(p_u text) returns int language sql security definer as $$
  select check_in_stage::int from public.session_participants
  where session_id = (select v from ids where k = 'n') and user_id = (select v from ids where k = p_u)
$$;
-- Alerts about someone, of one kind (all recipients).
create function pg_temp.alerts(p_subject text, p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where subject_id = (select v from ids where k = p_subject) and kind = p_kind
$$;
create function pg_temp.set_due(p_u text, p_ago interval) returns void language sql security definer as $$
  update public.session_participants set check_in_due_at = now() - p_ago, check_in_stage = 0
  where session_id = (select v from ids where k = 'n') and user_id = (select v from ids where k = p_u)
$$;
create function pg_temp.process() returns int language sql security definer as $$
  select private.process_check_ins()
$$;
create function pg_temp.near(p_t timestamptz, p_target timestamptz) returns boolean language sql as $$
  select p_t between p_target - interval '5 seconds' and p_target + interval '5 seconds'
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('a',    pg_temp.new_user('a@test.local')),
  ('b',    pg_temp.new_user('b@test.local')),
  ('c',    pg_temp.new_user('c@test.local')),
  ('late', pg_temp.new_user('late@test.local')),
  ('out',  pg_temp.new_user('out@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, k, pg_temp.id('lsu'), now() from ids where k <> 'lsu';

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n'), v from ids where k in ('a', 'b', 'c');

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.notifications'::regclass),
  'RLS is enabled on notifications');
select is((select count(*)::int from cron.job where jobname = 'process-check-ins'), 1,
  'the check-in job runs on the server every minute');
select is((select check_in_interval_minutes from public.sessions where id = pg_temp.id('n')), 45,
  'the default interval is 45 minutes');

-- ---------------------------------------------------------------------------
-- Timers start with the night
-- ---------------------------------------------------------------------------
select ok(pg_temp.due('a') is null, 'no timer before the night starts');
select pg_temp.as_user(pg_temp.id('host'));
select public.start_session(pg_temp.id('n'));
select ok(pg_temp.near(pg_temp.due('a'), now() + interval '45 minutes'), 'starting the night starts everyone''s timer');
select ok(pg_temp.near(pg_temp.due('host'), now() + interval '45 minutes'), '…including the host');

select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id) values (pg_temp.id('n'), pg_temp.id('late'));
select ok(pg_temp.near(pg_temp.due('late'), now() + interval '45 minutes'), 'joining a live night starts your timer');

select is(pg_temp.process(), 0, 'nobody is due yet, so nothing happens');

-- ---------------------------------------------------------------------------
-- The ladder
-- ---------------------------------------------------------------------------
-- a is 1 minute overdue: stage 1.
select pg_temp.set_due('a', '1 minute');
select is(pg_temp.process(), 1, 'one person moves up');
select is(pg_temp.stage('a'), 1, 'at the due time: stage 1');
select is(pg_temp.alerts('a', 'check_in_reminder'), 1, 'a reminder is queued for them');
select is(private.push_message((select id from public.notifications where subject_id = pg_temp.id('a') and kind = 'check_in_reminder')) ->> 'title',
  'Time to check in', '…and its push has real text');
select is(pg_temp.alerts('a', 'check_in_missed'), 0, 'nobody else is told yet');
select is(pg_temp.process(), 0, 'running the job again does nothing');
select is(pg_temp.alerts('a', 'check_in_reminder'), 1, '…and queues no duplicate');

-- b is 6 minutes overdue (the job "missed" stage 1): straight to stage 2.
select pg_temp.set_due('b', '6 minutes');
select pg_temp.process();
select is(pg_temp.stage('b'), 2, '5 minutes after due: stage 2');
select is(pg_temp.alerts('b', 'check_in_urgent'), 1, 'a louder reminder is queued for them');
select is(pg_temp.alerts('b', 'check_in_missed'), 0, 'still not told to the night');

-- c is 11 minutes overdue: stage 3, the night is told.
select pg_temp.set_due('c', '11 minutes');
select pg_temp.process();
select is(pg_temp.stage('c'), 3, '10 minutes after due: stage 3');
select is(pg_temp.alerts('c', 'check_in_missed'), 4, 'everyone else in the night is told (host, a, b, late)');
select is(pg_temp.alerts('c', 'check_in_urgent'), 1, 'c gets a louder reminder too');
select pg_temp.process();
select is(pg_temp.alerts('c', 'check_in_missed'), 4, 'the night is told only once');

-- What people can see.
select pg_temp.as_user(pg_temp.id('a'));
select is((select check_in_stage::int from public.session_participants
           where session_id = pg_temp.id('n') and user_id = pg_temp.id('c')), 3,
  'people in the night can see that c missed a check-in');
select is((select count(*)::int from public.notifications where subject_id = pg_temp.id('c')), 1,
  'a sees only their own alert about c');
select is((select count(*)::int from public.notifications where recipient_id <> auth.uid()), 0,
  'nobody can read other people''s alerts');
select throws_ok(format($$insert into public.notifications (recipient_id, session_id, subject_id, kind, due_at)
                          values (%L, %L, %L, 'check_in_missed', now())$$, pg_temp.id('b'), pg_temp.id('n'), pg_temp.id('a')),
  '42501', null, 'cannot create alerts directly');
select throws_ok(format($$update public.session_participants set check_in_stage = 0 where user_id = %L$$, pg_temp.id('c')),
  '42501', null, 'cannot change check-in state directly');
select pg_temp.as_user(pg_temp.id('out'));
select is((select count(*)::int from public.notifications), 0, 'outsiders see no alerts');

-- ---------------------------------------------------------------------------
-- Checking in
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('c'));
select ok(pg_temp.near(public.check_in(pg_temp.id('n')), now() + interval '45 minutes'), 'checking in returns the next due time');
select is(pg_temp.stage('c'), 0, 'checking in clears the stage');
select is(pg_temp.alerts('c', 'check_in_ok'), 4, 'after a miss, the night is told c is OK');
select is(pg_temp.alerts('c', 'check_in_missed'), 0, 'undelivered "missed" alerts are withdrawn');

select pg_temp.as_user(pg_temp.id('a'));
select public.check_in(pg_temp.id('n'));
select is(pg_temp.alerts('a', 'check_in_reminder'), 0, 'checking in withdraws your undelivered reminder');
select is(pg_temp.alerts('a', 'check_in_ok'), 0, 'no "OK" message when the night was never told');

select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format($$select public.check_in(%L)$$, pg_temp.id('n')), '42501', 'not_in_night',
  'outsiders cannot check in to a night');

-- ---------------------------------------------------------------------------
-- Snooze (once per night, +15 minutes)
-- ---------------------------------------------------------------------------
select pg_temp.set_due('b', '2 minutes');
select pg_temp.as_user(pg_temp.id('b'));
select ok(pg_temp.near(public.snooze_check_in(pg_temp.id('n')), now() + interval '15 minutes'),
  'snoozing when late gives 15 minutes from now');
select throws_ok(format($$select public.snooze_check_in(%L)$$, pg_temp.id('n')), '22023', 'snooze_used',
  'only one snooze per night');

select pg_temp.as_user(pg_temp.id('host'));
select ok(pg_temp.near(public.snooze_check_in(pg_temp.id('n')), pg_temp.due('host')),
  'snoozing early adds 15 minutes to your due time');
select ok(pg_temp.near(pg_temp.due('host'), now() + interval '60 minutes'), '…45 + 15 = 60 minutes from now');

select pg_temp.set_due('late', '11 minutes');
select pg_temp.process();
select pg_temp.as_user(pg_temp.id('late'));
select throws_ok(format($$select public.snooze_check_in(%L)$$, pg_temp.id('n')), '22023', 'check_in_missed',
  'once the night has been told, you check in instead of snoozing');

-- ---------------------------------------------------------------------------
-- Opting out, interval
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select public.set_check_ins_enabled(pg_temp.id('n'), false);
select ok(pg_temp.due('a') is null, 'turning check-ins off clears your timer');
select pg_temp.as_admin();
update public.session_participants set check_in_stage = 0 where user_id = pg_temp.id('a');
select is(pg_temp.process(), 0, 'people with check-ins off are never escalated');
select pg_temp.as_user(pg_temp.id('b'));
select is((select check_ins_enabled from public.session_participants
           where session_id = pg_temp.id('n') and user_id = pg_temp.id('a')), false,
  'the night can see that a turned check-ins off');
select pg_temp.as_user(pg_temp.id('a'));
select public.set_check_ins_enabled(pg_temp.id('n'), true);
select ok(pg_temp.near(pg_temp.due('a'), now() + interval '45 minutes'), 'turning them back on starts a fresh timer');

select pg_temp.as_user(pg_temp.id('b'));
select throws_ok(format($$select public.set_check_in_interval(%L, 60)$$, pg_temp.id('n')), '42501', 'not_allowed',
  'a member cannot change the interval');
select pg_temp.as_user(pg_temp.id('host'));
select throws_ok(format($$select public.set_check_in_interval(%L, 10)$$, pg_temp.id('n')), '22023', 'invalid_check_in_interval',
  'the interval can''t be under 15 minutes');
select throws_ok(format($$select public.set_check_in_interval(%L, 125)$$, pg_temp.id('n')), '22023', 'invalid_check_in_interval',
  'the interval can''t be over 2 hours');
select throws_ok(format($$select public.set_check_in_interval(%L, 47)$$, pg_temp.id('n')), '22023', 'invalid_check_in_interval',
  'the interval moves in 5-minute steps');
select throws_ok(format($$select public.set_check_in_interval(%L, null)$$, pg_temp.id('n')), '22023', 'invalid_check_in_interval',
  'the interval can''t be blank');
select lives_ok(format($$select public.set_check_in_interval(%L, 15)$$, pg_temp.id('n')), 'the host can set 15 minutes');
select lives_ok(format($$select public.set_check_in_interval(%L, 120)$$, pg_temp.id('n')), 'the host can set 2 hours');
select pg_temp.as_admin();
select throws_ok(format($$update public.sessions set check_in_interval_minutes = 130 where id = %L$$, pg_temp.id('n')),
  '23514', null, 'the table itself rejects intervals over 2 hours');
-- Changing the interval restarts running timers now, but never for someone already late.
select pg_temp.set_due('b', '1 minute');
select pg_temp.process();
select pg_temp.as_user(pg_temp.id('host'));
select ok(pg_temp.near(public.set_check_in_interval(pg_temp.id('n'), 15), now() + interval '15 minutes'),
  'changing the interval returns your new due time');
select ok(pg_temp.near(pg_temp.due('a'), now() + interval '15 minutes'),
  'changing the interval restarts everyone''s timer right away');
select ok(pg_temp.near(pg_temp.due('b'), now() - interval '1 minute'),
  'someone already late keeps their due time');
select is(pg_temp.stage('b'), 1, '…and their escalation keeps going');
select ok(pg_temp.near(public.set_check_in_interval(pg_temp.id('n'), 60), now() + interval '60 minutes'),
  'the host can set 60 minutes');
select ok(pg_temp.near(pg_temp.due('a'), now() + interval '60 minutes'), 'timers follow the latest interval');
select pg_temp.as_user(pg_temp.id('a'));
select ok(pg_temp.near(public.check_in(pg_temp.id('n')), now() + interval '60 minutes'), 'checking in uses the new interval');

-- ---------------------------------------------------------------------------
-- Cleanup
-- ---------------------------------------------------------------------------
select pg_temp.set_due('b', '6 minutes');
select pg_temp.process();
select pg_temp.as_user(pg_temp.id('b'));
select public.leave_session(pg_temp.id('n'));
select ok(pg_temp.due('b') is null, 'leaving clears your timer');
select is(pg_temp.alerts('b', 'check_in_urgent'), 0, 'leaving deletes undelivered alerts about you');

select pg_temp.as_user(pg_temp.id('host'));
select public.end_session(pg_temp.id('n'));
select pg_temp.as_admin();
select is((select count(*)::int from public.notifications where session_id = pg_temp.id('n')), 0,
  'ending the night deletes its alerts');
select is((select count(*)::int from public.session_participants
           where session_id = pg_temp.id('n') and check_in_due_at is not null), 0,
  'ending the night clears every timer');

select * from finish();
rollback;
