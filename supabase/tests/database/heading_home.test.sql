-- Heading home: ETA pushes, the server-side "not home yet" ladder, "I'm home", cancel.
begin;
select plan(36);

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
create function pg_temp.alerts(p_about text, p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where subject_id = (select v from ids where k = p_about) and kind = p_kind
$$;
create function pg_temp.alert_to(p_to text, p_about text, p_kind text) returns uuid language sql security definer as $$
  select id from public.notifications
  where recipient_id = (select v from ids where k = p_to) and subject_id = (select v from ids where k = p_about)
    and kind = p_kind
  order by created_at desc limit 1
$$;
create function pg_temp.me(p_u text) returns public.session_participants language sql security definer as $$
  select * from public.session_participants
  where session_id = (select v from ids where k = 'n') and user_id = (select v from ids where k = p_u)
$$;
create function pg_temp.set_eta_ago(p_u text, p_ago interval) returns void language sql security definer as $$
  update public.session_participants set home_eta = now() - p_ago, home_stage = 0
  where session_id = (select v from ids where k = 'n') and user_id = (select v from ids where k = p_u)
$$;
create function pg_temp.process() returns int language sql security definer as $$
  select private.process_heading_home()
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('a',    pg_temp.new_user('a@test.local')),
  ('b',    pg_temp.new_user('b@test.local')),
  ('out',  pg_temp.new_user('out@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), pg_temp.id('lsu'), now() from ids where k in ('host', 'a', 'b', 'out');

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n'), v from ids where k in ('a', 'b');
select pg_temp.as_user(pg_temp.id('host'));
select public.start_session(pg_temp.id('n'));
select public.register_push_token('ExponentPushToken[host1]');

select pg_temp.as_admin();
select is((select count(*)::int from cron.job where jobname = 'process-heading-home'), 1,
  'the server runs the ETA ladder every minute');

-- ---------------------------------------------------------------------------
-- Starting
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select throws_ok(format('select public.start_heading_home(%L, %L, now() + interval ''20 minutes'')', pg_temp.id('n'), 'jetpack'),
  '22023', 'invalid_travel', 'only walk / uber / lyft / ride');
select throws_ok(format('select public.start_heading_home(%L, %L, now())', pg_temp.id('n'), 'walk'),
  '22023', 'invalid_eta', 'the ETA must be in the future');
select throws_ok(format('select public.start_heading_home(%L, %L, now() + interval ''4 hours'')', pg_temp.id('n'), 'walk'),
  '22023', 'invalid_eta', '…and within 3 hours');
select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format('select public.start_heading_home(%L, %L, now() + interval ''20 minutes'')', pg_temp.id('n'), 'walk'),
  '42501', 'not_in_night', 'only people in the night');

select pg_temp.as_user(pg_temp.id('a'));
select lives_ok(format('select public.start_heading_home(%L, %L, now() + interval ''20 minutes'')', pg_temp.id('n'), 'walk'),
  'a heads home, walking, ~20 min');
select pg_temp.as_admin();
select ok((pg_temp.me('a')).left_at is null, 'heading home doesn''t leave the night');
select is((pg_temp.me('a')).home_travel, 'walk', 'how they''re getting home is saved');
select ok((pg_temp.me('a')).check_in_due_at is null, 'check-in reminders pause while heading home');
select is(pg_temp.alerts('a', 'heading_home'), 2, 'everyone else is told (host, b)');
select ok((select push_request_id is not null from public.notifications where id = pg_temp.alert_to('host', 'a', 'heading_home')),
  'the push goes out right away');
select is(private.push_message(pg_temp.alert_to('host', 'a', 'heading_home')) ->> 'title', 'A is heading home', 'the push says who');
select ok(private.push_message(pg_temp.alert_to('host', 'a', 'heading_home')) ->> 'body' like 'Walking · home by about %M',
  '…how, and about when');

-- Others can see it in the night.
select pg_temp.as_user(pg_temp.id('b'));
select is((select home_travel from public.session_participants
           where session_id = pg_temp.id('n') and user_id = pg_temp.id('a')), 'walk', 'people in the night see it');

-- Updating the ETA.
select pg_temp.as_user(pg_temp.id('a'));
select public.start_heading_home(pg_temp.id('n'), 'uber', now() + interval '30 minutes');
select pg_temp.as_admin();
select is((pg_temp.me('a')).home_travel, 'uber', 'changing how updates it');
select is((select count(*)::int from public.notifications
           where subject_id = pg_temp.id('a') and kind = 'heading_home' and due_at = (pg_temp.me('a')).home_eta), 2,
  'the night is told the new time (replacing the old pushes that hadn''t gone out)');

-- ---------------------------------------------------------------------------
-- The ladder
-- ---------------------------------------------------------------------------
select is(pg_temp.process(), 0, 'before the ETA, nothing happens');
select pg_temp.set_eta_ago('a', '1 minute');
select is(pg_temp.process(), 1, 'at the ETA…');
select is(pg_temp.alerts('a', 'home_reminder'), 1, '…a "Home yet?" reminder to them');
select is(private.push_message(pg_temp.alert_to('a', 'a', 'home_reminder')) ->> 'title', 'Home yet?', '…and its push has real text');
select is(pg_temp.alerts('a', 'home_overdue'), 0, 'nobody else is told yet');
select is(pg_temp.process(), 0, 'running again does nothing');

select pg_temp.set_eta_ago('a', '16 minutes');
update public.session_participants set home_stage = 1 where session_id = pg_temp.id('n') and user_id = pg_temp.id('a');
select pg_temp.process();
select is(pg_temp.alerts('a', 'home_overdue'), 2, '15 minutes after the ETA, the night is told');
select is(private.push_message(pg_temp.alert_to('host', 'a', 'home_overdue')) ->> 'interruptionLevel', 'time-sensitive',
  '"not home yet" is time sensitive');
select pg_temp.process();
select is(pg_temp.alerts('a', 'home_overdue'), 2, 'only once');

-- ---------------------------------------------------------------------------
-- I'm home
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select public.arrived_home(pg_temp.id('n'));
select pg_temp.as_admin();
select is((pg_temp.me('a')).left_reason, 'home', '"I''m home" leaves the night (as home)');
select ok((pg_temp.me('a')).home_eta is null and (pg_temp.me('a')).location_sharing = 'off',
  'heading-home is cleared and sharing stops');
select is(pg_temp.alerts('a', 'got_home'), 2, 'everyone else is told they got home');
select is(private.push_message(pg_temp.alert_to('host', 'a', 'got_home')) ->> 'title', 'A got home', '…by name');
select is(private.push_message(pg_temp.alert_to('host', 'a', 'got_home')) ->> 'collapseId',
  format('home:%s:%s', pg_temp.id('n'), pg_temp.id('a')), '…replacing "heading home" on the lock screen');
select pg_temp.as_user(pg_temp.id('a'));
select lives_ok(format('select public.arrived_home(%L)', pg_temp.id('n')), 'tapping it again is harmless');
select pg_temp.as_admin();
select is(pg_temp.alerts('a', 'got_home'), 2, '…and tells nobody twice');

-- ---------------------------------------------------------------------------
-- Not yet
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('b'));
select public.start_heading_home(pg_temp.id('n'), 'lyft', now() + interval '25 minutes');
select public.cancel_heading_home(pg_temp.id('n'));
select pg_temp.as_admin();
select ok((pg_temp.me('b')).home_eta is null, '"Not yet" cancels heading home');
select ok((pg_temp.me('b')).check_in_due_at > now(), '…and restarts the check-in timer');
select is((select count(*)::int from public.notifications
           where subject_id = pg_temp.id('b') and kind = 'heading_home' and delivered_at is null and push_request_id is null), 0,
  'pushes about it that hadn''t gone out are dropped');
select throws_ok($$select pg_temp.set_eta_ago('b', '30 minutes')$$, '23514', null,
  'an ETA can''t exist without heading home (nothing left for the ladder to act on)');

select * from finish();
rollback;
