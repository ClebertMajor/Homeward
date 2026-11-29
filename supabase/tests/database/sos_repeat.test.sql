-- SOS repeats until seen: who gets repeats, when they stop, and who can see "seen".
-- now() is fixed inside a transaction, so time passing = moving the SOS's created_at back.
-- Push requests are queued inside this transaction and rolled back, so nothing is sent.
begin;
select plan(25);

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

-- Admin helpers (bypass RLS).
create function pg_temp.sent_ago(p_sos text, p_seconds int) returns void language sql security definer as $$
  update public.sos_alerts set created_at = now() - make_interval(secs => p_seconds)
  where id = (select v from ids where k = p_sos)
$$;
create function pg_temp.repeats(p_sos text, p_to text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where sos_id = (select v from ids where k = p_sos) and kind = 'sos_repeat'
    and recipient_id = (select v from ids where k = p_to)
$$;
create function pg_temp.pending_repeats(p_sos text, p_to text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where sos_id = (select v from ids where k = p_sos) and kind = 'sos_repeat'
    and recipient_id = (select v from ids where k = p_to) and delivered_at is null and push_request_id is null
$$;
create function pg_temp.repeat_to(p_sos text, p_to text) returns uuid language sql security definer as $$
  select id from public.notifications
  where sos_id = (select v from ids where k = p_sos) and kind = 'sos_repeat'
    and recipient_id = (select v from ids where k = p_to)
  order by due_at desc limit 1
$$;
-- Pretend every queued push went out, so the next minute's repeat is a new row.
create function pg_temp.deliver_all() returns void language sql security definer as $$
  update public.notifications set delivered_at = now(), push_request_id = coalesce(push_request_id, 1)
  where delivered_at is null
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;
grant all on ids to anon, authenticated;

insert into ids values
  ('host', pg_temp.new_user('host@test.local')),
  ('a',    pg_temp.new_user('a@test.local')),     -- sends the SOS
  ('b',    pg_temp.new_user('b@test.local')),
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
-- Schema
-- ---------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.sos_acks'::regclass), 'RLS is enabled on sos_acks');
select ok(exists (select 1 from cron.job where jobname = 'process-sos-repeats'), 'repeats run every minute');

-- ---------------------------------------------------------------------------
-- Repeats
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select public.send_sos(pg_temp.id('s1'), pg_temp.id('n'));
select pg_temp.as_admin();

select is(private.process_sos_repeats(), 0, 'no repeat in the first minute');

select pg_temp.sent_ago('s1', 70);
select is(private.process_sos_repeats(), 2, 'after a minute, a repeat for each person who hasn''t seen it (host, b)');
select is(pg_temp.repeats('s1', 'a'), 0, 'never to the sender');
select is(private.process_sos_repeats(), 0, 'running again in the same minute adds nothing');

select is(private.push_message(pg_temp.repeat_to('s1', 'b'))->>'title', 'SOS from A', 'repeat title');
select is(private.push_message(pg_temp.repeat_to('s1', 'b'))->>'body',
  'Still needs help. Sent 1 min ago. Open Friday to see where they are.', 'repeat body says how long ago');
select is(private.push_message(pg_temp.repeat_to('s1', 'b'))->>'interruptionLevel', 'time-sensitive', 'repeats are time-sensitive');
select is(private.push_message(pg_temp.repeat_to('s1', 'b'))->>'collapseId',
  format('sos:%s', pg_temp.id('s1')), 'repeats replace the SOS on the lock screen instead of piling up');

-- b opens it.
select pg_temp.as_user(pg_temp.id('b'));
select lives_ok(format('select public.ack_sos(%L)', pg_temp.id('s1')), 'b opens the SOS');
select lives_ok(format('select public.ack_sos(%L)', pg_temp.id('s1')), 'opening it again is fine');
select pg_temp.as_admin();
select is(pg_temp.pending_repeats('s1', 'b'), 0, 'b''s queued repeat is dropped once seen');

-- host replies instead.
select pg_temp.as_user(pg_temp.id('host'));
select public.respond_to_sos(pg_temp.id('s1'), 'on_my_way');
select pg_temp.as_admin();
select is(private.push_message(pg_temp.repeat_to('s1', 'host')), null, 'a queued repeat is skipped once you reply');

select pg_temp.deliver_all();
select pg_temp.sent_ago('s1', 130);
select is(private.process_sos_repeats(), 0, 'no more repeats for people who saw it or replied');

-- ---------------------------------------------------------------------------
-- Stopping
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select public.resolve_sos(pg_temp.id('s1'), 'resolved');
select public.send_sos(pg_temp.id('s2'), pg_temp.id('n'));
select pg_temp.as_admin();

select pg_temp.sent_ago('s2', 61);
select is(private.process_sos_repeats(), 2, 'a new SOS repeats for everyone again');
select pg_temp.deliver_all();
select pg_temp.sent_ago('s2', 5 * 60 + 5);
select is(private.process_sos_repeats(), 2, 'still repeating at 5 minutes');
select pg_temp.deliver_all();
select pg_temp.sent_ago('s2', 6 * 60 + 5);
select is(private.process_sos_repeats(), 0, 'stops after 5 repeats');

select pg_temp.sent_ago('s2', 2 * 60 + 5);
select pg_temp.as_user(pg_temp.id('a'));
select public.resolve_sos(pg_temp.id('s2'), 'false_alarm');
select pg_temp.as_admin();
select is(private.process_sos_repeats(), 0, 'no repeats once the SOS is over');

-- ---------------------------------------------------------------------------
-- Who can see "seen"
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('a'));
select is((select count(*)::int from public.sos_acks where sos_id = pg_temp.id('s1')), 1, 'the sender sees who has seen it');
select lives_ok(format('select public.ack_sos(%L)', pg_temp.id('s1')), 'opening your own SOS is a no-op');
select is((select count(*)::int from public.sos_acks where user_id = pg_temp.id('a')), 0, '…and isn''t recorded');

select pg_temp.as_user(pg_temp.id('out'));
select is((select count(*)::int from public.sos_acks), 0, 'someone outside the night sees nothing');
select throws_ok(format('select public.ack_sos(%L)', pg_temp.id('s1')),
  '42501', 'not_allowed', 'someone outside the night cannot ack');
select throws_ok($$insert into public.sos_acks (sos_id, user_id) select v, auth.uid() from ids where k = 's1'$$,
  '42501', null, 'cannot write sos_acks directly');

select * from finish();
rollback;
