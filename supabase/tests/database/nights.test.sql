-- Nights out: creating, starting, hosts and co-hosts, leaving, removing, ending, auto-end.
begin;
select plan(60);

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

-- Read as admin (bypasses RLS).
create function pg_temp.status(p_k text) returns text language sql security definer as $$
  select status from public.sessions where id = (select v from ids where k = p_k)
$$;
create function pg_temp.reason(p_k text) returns text language sql security definer as $$
  select end_reason from public.sessions where id = (select v from ids where k = p_k)
$$;
create function pg_temp.in_count(p_k text) returns int language sql security definer as $$
  select count(*)::int from public.session_participants
  where session_id = (select v from ids where k = p_k) and left_at is null
$$;
create function pg_temp.role_of(p_s text, p_u text) returns text language sql security definer as $$
  select role from public.session_participants
  where session_id = (select v from ids where k = p_s) and user_id = (select v from ids where k = p_u)
    and left_at is null
$$;
-- Setup shortcut: put someone in a night (invite flows are tested in invites_friends.test.sql).
create function pg_temp.add(p_s text, p_u text) returns void language sql security definer as $$
  insert into public.session_participants (session_id, user_id)
  values ((select v from ids where k = p_s), (select v from ids where k = p_u))
$$;
create function pg_temp.night(p_title text, p_start interval, p_hours int) returns uuid language sql as $$
  select (public.create_night(p_title, null, now() + p_start, now() + p_start + make_interval(hours => p_hours))).id
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('co',   pg_temp.new_user('co@test.local')),
  ('m1',   pg_temp.new_user('m1@test.local')),
  ('m2',   pg_temp.new_user('m2@test.local')),
  ('out',  pg_temp.new_user('out@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, k, pg_temp.id('lsu'), now() from ids where k <> 'lsu';

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.plans'::regclass, 'public.sessions'::regclass,
                         'public.session_participants'::regclass)),
          'RLS is enabled on night tables');
select hasnt_column('public', 'sessions', 'group_id', 'nights no longer belong to crews');
select is((select count(*)::int from cron.job where jobname = 'end-expired-sessions'), 1,
  'auto-end job is scheduled');

-- ---------------------------------------------------------------------------
-- Creating
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 's1', pg_temp.night('Friday night', '1 hour', 5);
select is(pg_temp.status('s1'), 'scheduled', 'a new night starts out scheduled');
select is(pg_temp.role_of('s1', 'host'), 'host', 'the creator is the host');
select is((select title from public.plans p join public.sessions s on s.plan_id = p.id where s.id = pg_temp.id('s1')),
  'Friday night', 'the host can read the plan');

select throws_ok($$select public.create_night('x', null, now() + interval '1 hour', now())$$,
  '22023', 'invalid_plan_time', 'end before start is rejected');
select throws_ok($$select public.create_night('x', null, now(), now() + interval '19 hours')$$,
  '22023', 'invalid_plan_time', 'nights longer than 18 hours are rejected');
select throws_ok($$select public.create_night('x', null, now() + interval '15 days', now() + interval '15 days 2 hours')$$,
  '22023', 'invalid_plan_time', 'nights more than 14 days ahead are rejected');
select throws_ok($$insert into public.plans (title, starts_at, expected_end_at) values ('x', now(), now() + interval '1 hour')$$,
  '42501', null, 'cannot insert plans directly');
select throws_ok(format($$update public.sessions set status = 'active' where id = %L$$, pg_temp.id('s1')),
  '42501', null, 'cannot change night status directly');
select throws_ok(format($$insert into public.session_participants (session_id, user_id) values (%L, %L)$$,
    pg_temp.id('s1'), pg_temp.id('out')),
  '42501', null, 'cannot add people to a night directly');

select pg_temp.add('s1', 'co');
select pg_temp.add('s1', 'm1');
select pg_temp.add('s1', 'm2');

-- ---------------------------------------------------------------------------
-- Visibility
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('out'));
select is((select count(*)::int from public.sessions where id = pg_temp.id('s1')), 0,
  'someone not in the night cannot see it');
select is((select count(*)::int from public.plans p join public.sessions s on s.plan_id = p.id
           where s.id = pg_temp.id('s1')), 0, '…or its plan');
select is((select count(*)::int from public.session_participants where session_id = pg_temp.id('s1')), 0,
  '…or who is in it');
select pg_temp.as_user(pg_temp.id('m1'));
select is((select count(*)::int from public.session_participants where session_id = pg_temp.id('s1')), 4,
  'people in the night see everyone in it');

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
select throws_ok(format($$select public.set_participant_role(%L, %L, 'cohost')$$, pg_temp.id('s1'), pg_temp.id('m2')),
  '42501', 'not_allowed', 'a member cannot make co-hosts');
select pg_temp.as_user(pg_temp.id('host'));
select lives_ok(format($$select public.set_participant_role(%L, %L, 'cohost')$$, pg_temp.id('s1'), pg_temp.id('co')),
  'the host can make a co-host');
select is(pg_temp.role_of('s1', 'co'), 'cohost', 'they are a co-host');
select throws_ok(format($$select public.set_participant_role(%L, %L, 'host')$$, pg_temp.id('s1'), pg_temp.id('co')),
  '22023', 'invalid_role_change', 'there is only one host');
select throws_ok(format($$select public.set_participant_role(%L, %L, 'member')$$, pg_temp.id('s1'), pg_temp.id('host')),
  '22023', 'invalid_role_change', 'the host cannot demote themselves');
select pg_temp.as_user(pg_temp.id('co'));
select throws_ok(format($$select public.set_participant_role(%L, %L, 'cohost')$$, pg_temp.id('s1'), pg_temp.id('m1')),
  '42501', 'not_allowed', 'co-hosts cannot make co-hosts');
select throws_ok(format($$update public.session_participants set role = 'host' where user_id = %L$$, pg_temp.id('co')),
  '42501', null, 'cannot change roles directly');

-- ---------------------------------------------------------------------------
-- Starting
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), '42501', 'not_allowed',
  'someone not in the night cannot start it');
select pg_temp.as_user(pg_temp.id('m1'));
select lives_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), 'anyone in the night can start it');
select is(pg_temp.status('s1'), 'active', 'the night is live');
select lives_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), 'starting twice is harmless');
select pg_temp.as_admin();
select ok((select auto_end_at between expected.e + interval '4 hours' - interval '1 minute'
                                  and expected.e + interval '4 hours' + interval '1 minute'
           from public.sessions s, lateral (select expected_end_at e from public.plans where id = s.plan_id) expected
           where s.id = pg_temp.id('s1')),
  'auto-end is 4 hours after the expected end');

-- One live night at a time.
select pg_temp.as_user(pg_temp.id('m1'));
insert into ids select 's_other', pg_temp.night('Other', '0 hours', 3);
select throws_ok(format($$select public.start_session(%L)$$, pg_temp.id('s_other')), '23505', 'already_out',
  'you cannot start a second live night while you are out');
select public.cancel_plan(pg_temp.id('s_other'));

-- ---------------------------------------------------------------------------
-- Removing
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('m1'));
select throws_ok(format($$select public.remove_participant(%L, %L)$$, pg_temp.id('s1'), pg_temp.id('m2')),
  '42501', 'not_allowed', 'a member cannot remove anyone');
select pg_temp.as_user(pg_temp.id('co'));
select throws_ok(format($$select public.remove_participant(%L, %L)$$, pg_temp.id('s1'), pg_temp.id('host')),
  '42501', 'not_allowed', 'a co-host cannot remove the host');
select lives_ok(format($$select public.remove_participant(%L, %L)$$, pg_temp.id('s1'), pg_temp.id('m2')),
  'a co-host can remove a member');
select is(pg_temp.in_count('s1'), 3, 'they are out of the night');
select pg_temp.as_user(pg_temp.id('m2'));
select is((select count(*)::int from public.sessions where id = pg_temp.id('s1')), 0,
  'a removed person can no longer see the night');

-- ---------------------------------------------------------------------------
-- Ending: hosts and co-hosts only
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('m1'));
select throws_ok(format($$select public.end_session(%L)$$, pg_temp.id('s1')), '42501', 'not_allowed',
  'a member cannot end the night for everyone');

-- Host leaves: the co-host takes over.
select pg_temp.as_user(pg_temp.id('host'));
select lives_ok(format($$select public.leave_session(%L)$$, pg_temp.id('s1')), 'the host can leave');
select is(pg_temp.role_of('s1', 'co'), 'host', 'the co-host becomes host');
select is(pg_temp.status('s1'), 'active', 'the night goes on');
select pg_temp.as_user(pg_temp.id('host'));
select is((select count(*)::int from public.sessions where id = pg_temp.id('s1')), 1,
  'someone who left can still see the night in their history');

select pg_temp.as_user(pg_temp.id('co'));
select lives_ok(format($$select public.end_session(%L)$$, pg_temp.id('s1')), 'the (new) host can end the night');
select is(pg_temp.status('s1'), 'ended', 'the night is over');
select is(pg_temp.reason('s1'), 'ended_by_admin', 'end reason is recorded');
select is(pg_temp.in_count('s1'), 0, 'end hook marks everyone as out');
select pg_temp.as_admin();
select is((select count(*)::int from public.session_participants
           where session_id = pg_temp.id('s1') and left_reason = 'ended'), 2,
  'people still in when it ended are marked "ended"');
select pg_temp.as_user(pg_temp.id('co'));
select lives_ok(format($$select public.end_session(%L)$$, pg_temp.id('s1')), 'ending twice is harmless');
select throws_ok(format($$select public.start_session(%L)$$, pg_temp.id('s1')), '42501', 'not_allowed',
  'an ended night cannot be restarted');

-- ---------------------------------------------------------------------------
-- Last one out
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('m1'));
insert into ids select 's2', pg_temp.night('Later', '0 hours', 4);
select pg_temp.add('s2', 'm2');
select public.start_session(pg_temp.id('s2'));
select is(pg_temp.role_of('s2', 'm1'), 'host', 'm1 hosts');
select public.leave_session(pg_temp.id('s2'));
select is(pg_temp.role_of('s2', 'm2'), 'host', 'with no co-host, the longest-standing member becomes host');
select pg_temp.as_user(pg_temp.id('m2'));
select public.leave_session(pg_temp.id('s2'));
select is(pg_temp.status('s2'), 'ended', 'a live night ends when the last person leaves');
select is(pg_temp.reason('s2'), 'everyone_left', 'reason: everyone left');

select pg_temp.as_user(pg_temp.id('m1'));
insert into ids select 's3', pg_temp.night('Maybe', '1 day', 4);
select public.leave_session(pg_temp.id('s3'));
select is(pg_temp.status('s3'), 'canceled', 'a planned night is canceled when its last person leaves');

-- Deleting your account when you're the last one in ends the night.
select pg_temp.as_user(pg_temp.id('m2'));
insert into ids select 's4', pg_temp.night('Solo', '0 hours', 3);
select public.start_session(pg_temp.id('s4'));
select lives_ok($$select public.delete_my_account()$$, 'last person can delete their account mid-night');
select is(pg_temp.status('s4'), 'ended', 'the night ends');

-- ---------------------------------------------------------------------------
-- Auto-end and cancel (server-side, not the phone)
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 's5', pg_temp.night('Forgot to end', '0 hours', 3);
select public.start_session(pg_temp.id('s5'));
select pg_temp.as_admin();
select is(private.end_expired_sessions(), 0, 'nothing ends early');
update public.sessions set auto_end_at = now() - interval '1 second' where id = pg_temp.id('s5');
select is(private.end_expired_sessions(), 1, 'the auto-end job ends a forgotten night');
select is(pg_temp.reason('s5'), 'timed_out', 'reason: timed out');

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 's6', pg_temp.night('Never started', '0 hours', 2);
select pg_temp.as_admin();
update public.plans set expected_end_at = now() - interval '1 second', starts_at = now() - interval '2 hours'
  where id = (select plan_id from public.sessions where id = pg_temp.id('s6'));
select private.end_expired_sessions();
select is(pg_temp.status('s6'), 'canceled', 'a night that never started is canceled after its expected end');

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 's7', pg_temp.night('Maybe not', '1 day', 4);
select pg_temp.add('s7', 'm1');
select pg_temp.as_user(pg_temp.id('m1'));
select throws_ok(format($$select public.cancel_plan(%L)$$, pg_temp.id('s7')), '42501', 'not_allowed',
  'a member cannot cancel the night');
select pg_temp.as_user(pg_temp.id('host'));
select lives_ok(format($$select public.cancel_plan(%L)$$, pg_temp.id('s7')), 'the host can cancel a planned night');
select is(pg_temp.status('s7'), 'canceled', 'the night is canceled');

select * from finish();
rollback;
