-- Plans, sessions, participants (M2): lifecycle, rules, RLS, auto-end.
begin;
select plan(50);

-- ---------------------------------------------------------------------------
-- Helpers (same as profiles_groups.test.sql)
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

-- Status of a session, read as admin (bypasses RLS).
create function pg_temp.status(p_k text) returns text language sql security definer as $$
  select status from public.sessions where id = (select v from ids where k = p_k)
$$;
create function pg_temp.reason(p_k text) returns text language sql security definer as $$
  select end_reason from public.sessions where id = (select v from ids where k = p_k)
$$;
create function pg_temp.active_count(p_k text) returns int language sql security definer as $$
  select count(*)::int from public.session_participants
  where session_id = (select v from ids where k = p_k) and left_at is null
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- People: owner, admin, two members, an outsider.
insert into ids values
  ('owner',  pg_temp.new_user('owner@test.local')),
  ('admin',  pg_temp.new_user('admin@test.local')),
  ('m1',     pg_temp.new_user('m1@test.local')),
  ('m2',     pg_temp.new_user('m2@test.local')),
  ('out',    pg_temp.new_user('out@test.local')),
  ('lsu',    (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, k, pg_temp.id('lsu'), now() from ids where k <> 'lsu';

select pg_temp.as_user(pg_temp.id('owner'));
insert into ids select 'g', (public.create_group('Crew')).id;
select pg_temp.as_user(pg_temp.id('out'));
insert into ids select 'g_other', (public.create_group('Other crew')).id;

select pg_temp.as_admin();
insert into public.group_members (group_id, user_id, role) values
  (pg_temp.id('g'), pg_temp.id('admin'), 'admin'),
  (pg_temp.id('g'), pg_temp.id('m1'), 'member'),
  (pg_temp.id('g'), pg_temp.id('m2'), 'member');

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.plans'::regclass, 'public.sessions'::regclass,
                         'public.session_participants'::regclass)),
          'RLS is enabled on all M2 tables');
select is((select count(*)::int from cron.job where jobname = 'end-expired-sessions'), 1,
  'auto-end job is scheduled');

-- ---------------------------------------------------------------------------
-- Creating plans
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('m1'));
insert into ids select 's1', (public.create_plan(pg_temp.id('g'), 'Friday night', 'Tigerland',
  now() + interval '1 hour', now() + interval '6 hours')).id;
select is(pg_temp.status('s1'), 'scheduled', 'any member can create a plan; its session starts scheduled');

select throws_ok(
  format($$select public.create_plan(%L, 'x', null, now() + interval '1 hour', now())$$, pg_temp.id('g')),
  '22023', 'invalid_plan_time', 'end before start is rejected');
select throws_ok(
  format($$select public.create_plan(%L, 'x', null, now(), now() + interval '19 hours')$$, pg_temp.id('g')),
  '22023', 'invalid_plan_time', 'plans longer than 18 hours are rejected');
select throws_ok(
  format($$select public.create_plan(%L, 'x', null, now() + interval '15 days', now() + interval '15 days 2 hours')$$, pg_temp.id('g')),
  '22023', 'invalid_plan_time', 'plans more than 14 days ahead are rejected');
select throws_ok(
  format($$select public.create_plan(%L, 'x', null, now(), now() + interval '2 hours')$$, pg_temp.id('g_other')),
  '42501', 'not_allowed', 'cannot create a plan for a group you are not in');
select throws_ok(
  format($$insert into public.plans (group_id, title, starts_at, expected_end_at) values (%L, 'x', now(), now() + interval '1 hour')$$, pg_temp.id('g')),
  '42501', null, 'cannot insert plans directly');
select throws_ok(
  format($$update public.sessions set status = 'active' where id = %L$$, pg_temp.id('s1')),
  '42501', null, 'cannot change session status directly');

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('out'));
select is((select count(*)::int from public.plans where group_id = pg_temp.id('g')), 0,
  'non-member cannot read another group''s plans');
select is((select count(*)::int from public.sessions where group_id = pg_temp.id('g')), 0,
  'non-member cannot read another group''s sessions');
select throws_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), '42501', 'not_allowed',
  'non-member cannot start the session');

select pg_temp.as_user(pg_temp.id('m2'));
select is((select title from public.plans p join public.sessions s on s.plan_id = p.id where s.id = pg_temp.id('s1')),
  'Friday night', 'group members can read the plan');

-- ---------------------------------------------------------------------------
-- Starting, joining (tap to start; never automatic)
-- ---------------------------------------------------------------------------
select pg_temp.as_admin();
select private.end_expired_sessions();
select is(pg_temp.status('s1'), 'scheduled', 'a scheduled session does not start on its own');

select pg_temp.as_user(pg_temp.id('m2'));
select throws_ok(format($$select public.join_session(%L)$$, pg_temp.id('s1')), '22023', 'session_not_active',
  'cannot join a session that has not started');

select pg_temp.as_user(pg_temp.id('m1'));
select lives_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), 'any member can start a session');
select is(pg_temp.status('s1'), 'active', 'session is active');
select is(pg_temp.active_count('s1'), 1, 'the starter is in the session');
select lives_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), 'starting twice is harmless');

select pg_temp.as_admin();
select ok((select auto_end_at between expected.e + interval '4 hours' - interval '1 minute'
                                  and expected.e + interval '4 hours' + interval '1 minute'
           from public.sessions s, lateral (select expected_end_at e from public.plans where id = s.plan_id) expected
           where s.id = pg_temp.id('s1')),
  'auto-end is 4 hours after the expected end');

select pg_temp.as_user(pg_temp.id('m2'));
select lives_ok(format($$select public.join_session(%L)$$, pg_temp.id('s1')), 'members can join an active session');
select lives_ok(format($$select public.join_session(%L)$$, pg_temp.id('s1')), 'joining twice is harmless');
select pg_temp.as_user(pg_temp.id('owner'));
select public.join_session(pg_temp.id('s1'));
select is(pg_temp.active_count('s1'), 3, 'three people are in');
select is((select count(*)::int from public.session_participants where session_id = pg_temp.id('s1')), 3,
  'members can see who is in');

-- One active session per group
select pg_temp.as_user(pg_temp.id('m2'));
insert into ids select 's2', (public.create_plan(pg_temp.id('g'), 'Later', null,
  now() + interval '2 days', now() + interval '2 days 5 hours')).id;
select throws_ok(format($$select public.start_session(%L)$$, pg_temp.id('s2')), '23505', 'session_already_active',
  'a group can only have one active session');

-- ---------------------------------------------------------------------------
-- Ending: owners/admins only
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('m1'));
select throws_ok(format($$select public.end_session(%L)$$, pg_temp.id('s1')), '42501', 'not_allowed',
  'a regular member cannot end the session for everyone');

-- Leaving
select lives_ok(format($$select public.leave_session(%L)$$, pg_temp.id('s1')), 'anyone can leave');
select is(pg_temp.active_count('s1'), 2, 'leaving removes you');
select is(pg_temp.status('s1'), 'active', 'session continues while others are in');

select pg_temp.as_user(pg_temp.id('admin'));
select lives_ok(format($$select public.end_session(%L)$$, pg_temp.id('s1')), 'an admin can end the session');
select is(pg_temp.status('s1'), 'ended', 'session is ended');
select is(pg_temp.reason('s1'), 'ended_by_admin', 'end reason is recorded');
select is(pg_temp.active_count('s1'), 0, 'end hook marks everyone as left');
select lives_ok(format($$select public.end_session(%L)$$, pg_temp.id('s1')), 'ending twice is harmless');

select pg_temp.as_user(pg_temp.id('m2'));
select throws_ok(format($$select public.join_session(%L)$$, pg_temp.id('s1')), '22023', 'session_not_active',
  'cannot join an ended session');
select throws_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), '22023', 'session_not_startable',
  'an ended session cannot be restarted');

-- ---------------------------------------------------------------------------
-- Everyone leaves -> session ends
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('m2'));
select public.start_session(pg_temp.id('s2'));
select pg_temp.as_user(pg_temp.id('m1'));
select public.join_session(pg_temp.id('s2'));
select public.leave_session(pg_temp.id('s2'));
select pg_temp.as_user(pg_temp.id('m2'));
select public.leave_session(pg_temp.id('s2'));
select is(pg_temp.status('s2'), 'ended', 'session ends when the last person leaves');
select is(pg_temp.reason('s2'), 'everyone_left', 'reason: everyone left');

-- Leaving the group takes you out of its session
select pg_temp.as_user(pg_temp.id('m1'));
insert into ids select 's3', (public.create_plan(pg_temp.id('g'), 'Saturday', null, now(), now() + interval '5 hours')).id;
select public.start_session(pg_temp.id('s3'));
select pg_temp.as_user(pg_temp.id('m2'));
select public.join_session(pg_temp.id('s3'));
select public.leave_group(pg_temp.id('g'));
select is(pg_temp.active_count('s3'), 1, 'leaving the group takes you out of its active session');
select is(pg_temp.status('s3'), 'active', 'session continues for the others');

-- Deleting your account when you're the last one in ends the session
select pg_temp.as_user(pg_temp.id('m1'));
select lives_ok($$select public.delete_my_account()$$, 'last participant can delete their account mid-session');
select is(pg_temp.status('s3'), 'ended', 'session ends when its last participant deletes their account');

-- ---------------------------------------------------------------------------
-- Auto-end and cleanup (server-side, not the phone)
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('owner'));
insert into ids select 's4', (public.create_plan(pg_temp.id('g'), 'Forgot to end', null, now(), now() + interval '3 hours')).id;
select public.start_session(pg_temp.id('s4'));
select pg_temp.as_admin();
select is(private.end_expired_sessions(), 0, 'nothing ends early');
update public.sessions set auto_end_at = now() - interval '1 second' where id = pg_temp.id('s4');
select is(private.end_expired_sessions(), 1, 'the auto-end job ends one forgotten session');
select is(pg_temp.reason('s4'), 'timed_out', 'reason: timed out');
select is(private.end_expired_sessions(), 0, 'running the job again does nothing');

-- Plans that never start are canceled after their expected end.
select pg_temp.as_user(pg_temp.id('owner'));
insert into ids select 's5', (public.create_plan(pg_temp.id('g'), 'Never started', null, now(), now() + interval '2 hours')).id;
select pg_temp.as_admin();
update public.plans set expected_end_at = now() - interval '1 second', starts_at = now() - interval '2 hours'
  where id = (select plan_id from public.sessions where id = pg_temp.id('s5'));
select private.end_expired_sessions();
select is(pg_temp.status('s5'), 'canceled', 'a plan that never started is canceled after its expected end');

-- ---------------------------------------------------------------------------
-- Canceling
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('admin'));
insert into ids select 's6', (public.create_plan(pg_temp.id('g'), 'Maybe', null, now() + interval '1 day', now() + interval '1 day 4 hours')).id;
select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format($$select public.cancel_plan(%L)$$, pg_temp.id('s6')), '42501', 'not_allowed',
  'outsiders cannot cancel plans');
select pg_temp.as_user(pg_temp.id('admin'));
select lives_ok(format($$select public.cancel_plan(%L)$$, pg_temp.id('s6')), 'creator can cancel a scheduled plan');
select is(pg_temp.status('s6'), 'canceled', 'plan is canceled');

select * from finish();
rollback;
