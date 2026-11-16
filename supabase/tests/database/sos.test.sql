-- SOS (M6 step 1): sending (idempotent), who sees it, replies, resolving, closing.
-- Push requests are only queued inside this transaction and rolled back, so nothing is sent.
begin;
select plan(54);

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

-- Admin reads (bypass RLS).
create function pg_temp.alerts(p_sos text, p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where sos_id = (select v from ids where k = p_sos) and kind = p_kind
$$;
create function pg_temp.alert_to(p_sos text, p_kind text, p_to text) returns uuid language sql security definer as $$
  select id from public.notifications
  where sos_id = (select v from ids where k = p_sos) and kind = p_kind
    and recipient_id = (select v from ids where k = p_to)
  order by created_at desc limit 1
$$;
create function pg_temp.reply_to(p_sos text, p_to text, p_from text) returns uuid language sql security definer as $$
  select id from public.notifications
  where sos_id = (select v from ids where k = p_sos) and kind = 'sos_response'
    and recipient_id = (select v from ids where k = p_to) and subject_id = (select v from ids where k = p_from)
$$;
create function pg_temp.sos(p_k text) returns public.sos_alerts language sql security definer as $$
  select * from public.sos_alerts where id = (select v from ids where k = p_k)
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('a',    pg_temp.new_user('a@test.local')),
  ('b',    pg_temp.new_user('b@test.local')),
  ('out',  pg_temp.new_user('out@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu')),
  ('s1', gen_random_uuid()), ('s2', gen_random_uuid()), ('s3', gen_random_uuid()),
  ('s4', gen_random_uuid()), ('s5', gen_random_uuid()), ('s6', gen_random_uuid());
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), pg_temp.id('lsu'), now() from ids where k in ('host', 'a', 'b', 'out');

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n'), v from ids where k in ('a', 'b');
-- out has a night that hasn't started.
select pg_temp.as_user(pg_temp.id('out'));
insert into ids select 'later', (public.create_night('Later', null, now() + interval '1 day', now() + interval '1 day 5 hours')).id;
select pg_temp.as_user(pg_temp.id('host'));
select public.register_push_token('ExponentPushToken[host1]');

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select pg_temp.as_admin();
select ok((select relrowsecurity from pg_class where oid = 'public.sos_alerts'::regclass), 'RLS is enabled on sos_alerts');
select ok((select relrowsecurity from pg_class where oid = 'public.sos_responses'::regclass), 'RLS is enabled on sos_responses');

-- ---------------------------------------------------------------------------
-- Who can send
-- ---------------------------------------------------------------------------
select pg_temp.as_user(null);
select throws_ok(format('select public.send_sos(%L, %L)', pg_temp.id('s1'), pg_temp.id('n')),
  '42501', null, 'signed-out people can''t send an SOS');

select pg_temp.as_user(pg_temp.id('a'));
select throws_ok(format('select public.send_sos(%L, %L)', pg_temp.id('s1'), pg_temp.id('n')),
  '42501', 'not_in_night', 'no SOS before the night starts');

select pg_temp.as_user(pg_temp.id('host'));
select public.start_session(pg_temp.id('n'));

select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format('select public.send_sos(%L, %L)', pg_temp.id('s1'), pg_temp.id('n')),
  '42501', 'not_in_night', 'you can''t send an SOS to a night you''re not in');
select throws_ok(format('select public.send_sos(%L, %L)', pg_temp.id('s1'), pg_temp.id('later')),
  '42501', 'not_in_night', '…or to your night that hasn''t started');

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select is(public.send_sos(pg_temp.id('s1'), pg_temp.id('n'), 30.41, -91.18, 12, now(), 0.35, now()),
  pg_temp.id('s1'), 'a sends an SOS');
select is(pg_temp.alerts('s1', 'sos'), 2, 'everyone else in the night is told (host, b)');
select is((select count(*)::int from public.notifications where kind = 'sos' and recipient_id = pg_temp.id('a')), 0,
  'not the sender');
select pg_temp.as_admin();
select ok((select push_request_id is not null from public.notifications where id = pg_temp.alert_to('s1', 'sos', 'host')),
  'the push goes out right away, not on the next minute');

select pg_temp.as_user(pg_temp.id('a'));
select is(public.send_sos(pg_temp.id('s1'), pg_temp.id('n'), 30.41, -91.18, 12, now(), 0.35, now()),
  pg_temp.id('s1'), 'retrying with the same id is fine');
select is(pg_temp.alerts('s1', 'sos'), 2, '…and doesn''t tell anyone twice');
select is(public.send_sos(pg_temp.id('s2'), pg_temp.id('n')), pg_temp.id('s1'),
  'a second press while one is open returns the open one');
select pg_temp.as_admin();
select is((select count(*)::int from public.sos_alerts), 1, 'only one SOS exists');
select is((pg_temp.sos('s1')).battery_level, 0.35::real, 'battery is stored');

select pg_temp.as_user(pg_temp.id('host'));
select throws_ok(format('select public.send_sos(%L, %L)', pg_temp.id('s1'), pg_temp.id('n')),
  '42501', 'not_allowed', 'someone else''s SOS id can''t be reused');

-- ---------------------------------------------------------------------------
-- Who can see
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('b'));
select is((select latitude from public.sos_alerts where id = pg_temp.id('s1')), 30.41::double precision,
  'people in the night see the SOS and where they are');
select pg_temp.as_user(pg_temp.id('out'));
select is((select count(*)::int from public.sos_alerts), 0, 'people outside the night see nothing');

select pg_temp.as_admin();
select is(private.push_message(pg_temp.alert_to('s1', 'sos', 'host')) ->> 'title', 'SOS from A', 'the push says who');
select is(private.push_message(pg_temp.alert_to('s1', 'sos', 'host')) ->> 'interruptionLevel', 'time-sensitive',
  'SOS pushes are time sensitive');
select ok(position('30.41' in private.push_message(pg_temp.alert_to('s1', 'sos', 'host'))::text) = 0,
  'no location in the push');
select is(private.push_message(pg_temp.alert_to('s1', 'sos', 'host')) -> 'data' ->> 'sosId', pg_temp.id('s1')::text,
  'tapping it opens the SOS');

-- ---------------------------------------------------------------------------
-- Live updates
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select ok(public.update_sos(pg_temp.id('s1'), 30.42, -91.19, 8, now(), 0.3), 'the sender updates their location');
select pg_temp.as_user(pg_temp.id('b'));
select ok(not public.update_sos(pg_temp.id('s1'), 1, 1), 'nobody else can');
select is((select latitude from public.sos_alerts where id = pg_temp.id('s1')), 30.42::double precision,
  '…and the location is still the sender''s');

-- ---------------------------------------------------------------------------
-- Replies
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select throws_ok(format('select public.respond_to_sos(%L, %L)', pg_temp.id('s1'), 'on_my_way'),
  '22023', 'own_sos', 'you can''t reply to your own SOS');
select pg_temp.as_user(pg_temp.id('out'));
select throws_ok(format('select public.respond_to_sos(%L, %L)', pg_temp.id('s1'), 'on_my_way'),
  '42501', 'not_allowed', 'people outside the night can''t reply');
select pg_temp.as_user(pg_temp.id('b'));
select throws_ok(format('select public.respond_to_sos(%L, %L)', pg_temp.id('s1'), 'hi'),
  '22023', 'invalid_response', 'only the three replies');

select public.respond_to_sos(pg_temp.id('s1'), 'on_my_way');
select is(pg_temp.alerts('s1', 'sos_response'), 2, 'a reply is pushed to everyone else (host, a)');
select public.respond_to_sos(pg_temp.id('s1'), 'on_my_way');
select is(pg_temp.alerts('s1', 'sos_response'), 2, 'retrying the same reply pushes nothing new');
select pg_temp.as_admin();
select is(private.push_message(pg_temp.reply_to('s1', 'a', 'b')) ->> 'title', 'B is on the way',
  'the sender hears who''s coming');

select pg_temp.as_user(pg_temp.id('b'));
select public.respond_to_sos(pg_temp.id('s1'), 'called_911');
select is(pg_temp.alerts('s1', 'sos_response'), 2, 'changing your reply replaces the pushes that haven''t gone out');
select pg_temp.as_admin();
select is(private.push_message(pg_temp.reply_to('s1', 'host', 'b')) ->> 'title', 'B called 911', '…with the new reply');

select pg_temp.as_user(pg_temp.id('host'));
select public.respond_to_sos(pg_temp.id('s1'), 'calling');
select pg_temp.as_admin();
select is(private.push_message(pg_temp.reply_to('s1', 'a', 'host')) ->> 'title', 'Host is calling you',
  'the sender: "is calling you"');
select is(private.push_message(pg_temp.reply_to('s1', 'b', 'host')) ->> 'title', 'Host is calling A',
  'everyone else: "is calling A"');

select pg_temp.as_user(pg_temp.id('a'));
select is((select count(*)::int from public.sos_responses where sos_id = pg_temp.id('s1')), 2,
  'the sender sees the replies');
select pg_temp.as_user(pg_temp.id('out'));
select is((select count(*)::int from public.sos_responses), 0, 'outsiders don''t');

-- ---------------------------------------------------------------------------
-- Resolving
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('b'));
select throws_ok(format('select public.resolve_sos(%L, %L)', pg_temp.id('s1'), 'resolved'),
  '42501', 'not_allowed', 'a member can''t resolve someone else''s SOS');

select pg_temp.as_user(pg_temp.id('a'));
select public.resolve_sos(pg_temp.id('s1'), 'false_alarm');
select pg_temp.as_admin();
select is((pg_temp.sos('s1')).status, 'false_alarm', 'the sender marks it a false alarm');
select ok((pg_temp.sos('s1')).latitude is null and (pg_temp.sos('s1')).location_at is null,
  'the location is deleted');
select is(pg_temp.alerts('s1', 'sos_resolved'), 2, 'everyone else gets a follow-up');
select is((select count(*)::int from public.notifications where sos_id = pg_temp.id('s1') and kind <> 'sos_resolved' and delivered_at is null), 0,
  'pushes about it that hadn''t gone out are dropped');
select is(private.push_message(pg_temp.alert_to('s1', 'sos_resolved', 'b')) ->> 'title', 'A’s SOS was a false alarm',
  'the follow-up says false alarm');
select pg_temp.as_user(pg_temp.id('a'));
select lives_ok(format('select public.resolve_sos(%L, %L)', pg_temp.id('s1'), 'resolved'), 'resolving again is harmless');
select is(pg_temp.alerts('s1', 'sos_resolved'), 2, '…and sends nothing');
select pg_temp.as_user(pg_temp.id('b'));
select throws_ok(format('select public.respond_to_sos(%L, %L)', pg_temp.id('s1'), 'calling'),
  '22023', 'sos_not_active', 'no replies after it''s resolved');

-- A host resolves someone else's.
select pg_temp.as_user(pg_temp.id('a'));
select public.send_sos(pg_temp.id('s3'), pg_temp.id('n'), 30.41, -91.18, 12, now(), 0.3, now());
select pg_temp.as_user(pg_temp.id('host'));
select public.resolve_sos(pg_temp.id('s3'), 'resolved');
select pg_temp.as_admin();
select is((pg_temp.sos('s3')).resolved_by, pg_temp.id('host'), 'a host can resolve someone''s SOS');
select is(private.push_message(pg_temp.alert_to('s3', 'sos_resolved', 'a')) ->> 'title', 'Your SOS is resolved',
  'the sender is told');
select is(private.push_message(pg_temp.alert_to('s3', 'sos_resolved', 'a')) ->> 'body', 'Host marked it resolved.',
  '…and by whom');
select is(private.push_message(pg_temp.alert_to('s3', 'sos_resolved', 'b')) ->> 'title', 'A is safe',
  'everyone else hears they''re safe');

-- ---------------------------------------------------------------------------
-- Closing
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select public.send_sos(pg_temp.id('s4'), pg_temp.id('n'), 30.41, -91.18, 12, now(), 0.3, now());
select public.leave_session(pg_temp.id('n'));
select pg_temp.as_admin();
select ok((pg_temp.sos('s4')).status = 'closed' and (pg_temp.sos('s4')).latitude is null,
  'leaving the night closes your SOS and deletes the location');
select pg_temp.as_user(pg_temp.id('a'));
select is((select count(*)::int from public.sos_alerts), 3, 'you still see your own SOS history after leaving');
select pg_temp.as_user(pg_temp.id('host'));
select is((select count(*)::int from public.sos_alerts where id = pg_temp.id('s4')), 1,
  'the night still sees it (without the location)');

select pg_temp.as_user(pg_temp.id('b'));
select public.send_sos(pg_temp.id('s5'), pg_temp.id('n'), 30.41, -91.18, 12, now(), 0.3, now());
select pg_temp.as_user(pg_temp.id('host'));
select public.end_session(pg_temp.id('n'));
select pg_temp.as_admin();
select ok((pg_temp.sos('s5')).status = 'closed' and (pg_temp.sos('s5')).latitude is null,
  'ending the night closes open SOS alerts and deletes the location');

select * from finish();
rollback;
