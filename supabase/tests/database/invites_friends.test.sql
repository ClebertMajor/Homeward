-- Invites (personal codes, host approval, in-app invites) and friends.
begin;
select plan(71);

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
create temp table codes (k text primary key, c text);
create function pg_temp.id(p_k text) returns uuid language sql stable as $$
  select v from ids where k = p_k
$$;
create function pg_temp.code(p_k text) returns text language sql stable as $$
  select c from codes where k = p_k
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;
grant all on ids, codes to anon, authenticated;

create function pg_temp.in_night(p_s text, p_u text) returns boolean language sql security definer as $$
  select exists (select 1 from public.session_participants
    where session_id = (select v from ids where k = p_s) and user_id = (select v from ids where k = p_u)
      and left_at is null)
$$;
create function pg_temp.in_count(p_s text) returns int language sql security definer as $$
  select count(*)::int from public.session_participants
  where session_id = (select v from ids where k = p_s) and left_at is null
$$;
create function pg_temp.invite_status(p_s text, p_u text) returns text language sql security definer as $$
  select status from public.session_invites
  where session_id = (select v from ids where k = p_s) and invitee_id = (select v from ids where k = p_u)
  order by created_at desc, id desc limit 1
$$;
create function pg_temp.invite_id(p_s text, p_u text) returns uuid language sql security definer as $$
  select id from public.session_invites
  where session_id = (select v from ids where k = p_s) and invitee_id = (select v from ids where k = p_u)
    and status in ('awaiting_host', 'pending')
$$;
create function pg_temp.join_status(p_code text) returns text language sql as $$
  select public.join_with_code(p_code) ->> 'status'
$$;
-- Setup shortcut: make two people friends.
create function pg_temp.befriend(p_a text, p_b text) returns void language sql security definer as $$
  insert into public.friendships (requester_id, addressee_id, status)
  values ((select v from ids where k = p_a), (select v from ids where k = p_b), 'accepted')
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into ids values
  ('host',  pg_temp.new_user('host@test.local')),
  ('co',    pg_temp.new_user('co@test.local')),
  ('mem',   pg_temp.new_user('mem@test.local')),
  ('a',     pg_temp.new_user('a@test.local')),
  ('b',     pg_temp.new_user('b@test.local')),
  ('c',     pg_temp.new_user('c@test.local')),
  ('d',     pg_temp.new_user('d@test.local')),
  ('nobody', pg_temp.new_user('nobody@test.local')),
  ('lsu',   (select id from public.campuses where slug = 'lsu'));
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, k, pg_temp.id('lsu'), now() from ids where k <> 'lsu';

select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n', (public.create_night('Friday', 'Tigerland', now(), now() + interval '5 hours')).id;

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.session_invite_codes'::regclass, 'public.session_invites'::regclass,
                         'public.friendships'::regclass)),
  'RLS is enabled on invite and friend tables');

-- ---------------------------------------------------------------------------
-- Personal codes
-- ---------------------------------------------------------------------------
insert into codes select 'host', public.my_invite_code(pg_temp.id('n'));
select matches(pg_temp.code('host'), '^[A-HJ-NP-Z2-9]{8}$', 'codes are 8 easy-to-read characters');
select is(public.my_invite_code(pg_temp.id('n')), pg_temp.code('host'), 'you keep the same code for the night');

select pg_temp.as_user(pg_temp.id('a'));
select throws_ok(format($$select public.my_invite_code(%L)$$, pg_temp.id('n')), '42501', 'not_allowed',
  'you need to be in the night to get a code');
select throws_ok($$select public.join_with_code('ZZZZZZZZ')$$, '22023', 'invalid_invite', 'an unknown code fails');
select throws_ok($$insert into public.session_invites (session_id, invitee_id, status) values (gen_random_uuid(), auth.uid(), 'pending')$$,
  '42501', null, 'cannot insert invites directly');

-- Host's code: straight in.
select is(pg_temp.join_status(lower(pg_temp.code('host'))), 'joined', 'the host''s code lets you join right away (any case)');
select ok(pg_temp.in_night('n', 'a'), 'a is in the night');
select is(pg_temp.join_status(pg_temp.code('host')), 'joined', 'using a code twice is harmless');

-- Codes are private to their owner.
select is((select count(*)::int from public.session_invite_codes where session_id = pg_temp.id('n')), 0,
  'you cannot see other people''s codes');

-- Co-host's code: straight in.
select pg_temp.as_user(pg_temp.id('co'));
select public.join_with_code(pg_temp.code('host'));
select pg_temp.as_user(pg_temp.id('host'));
select public.set_participant_role(pg_temp.id('n'), pg_temp.id('co'), 'cohost');
select pg_temp.as_user(pg_temp.id('co'));
insert into codes select 'co', public.my_invite_code(pg_temp.id('n'));
select pg_temp.as_user(pg_temp.id('mem'));
select is(pg_temp.join_status(pg_temp.code('co')), 'joined', 'a co-host''s code lets you join right away');

-- Member's code: needs approval.
insert into codes select 'mem', public.my_invite_code(pg_temp.id('n'));
select pg_temp.as_user(pg_temp.id('b'));
select is(pg_temp.join_status(pg_temp.code('mem')), 'requested', 'a member''s code sends a join request');
select ok(not pg_temp.in_night('n', 'b'), 'b is not in yet');
select is(pg_temp.join_status(pg_temp.code('mem')), 'requested', 'asking twice keeps one request');
select is((select count(*)::int from public.session_invites where invitee_id = pg_temp.id('b')), 1,
  'b can see their own request');
select is((select count(*)::int from public.sessions where id = pg_temp.id('n')), 1,
  'b can see the night they asked to join');
select is((select count(*)::int from public.session_locations where session_id = pg_temp.id('n')), 0,
  '…but no locations');

select pg_temp.as_user(pg_temp.id('mem'));
select throws_ok(format($$select public.review_invite(%L, true)$$, pg_temp.invite_id('n', 'b')),
  '42501', 'not_allowed', 'a member cannot approve requests');
select pg_temp.as_user(pg_temp.id('host'));
select is((select count(*)::int from public.profiles where id = pg_temp.id('b')), 1,
  'the host can see who is asking to join');
select lives_ok(format($$select public.review_invite(%L, true)$$, pg_temp.invite_id('n', 'b')),
  'the host approves the request');
select ok(pg_temp.in_night('n', 'b'), 'an approved code request joins right away');
select is(pg_temp.invite_status('n', 'b'), 'accepted', 'the request is marked accepted');

select pg_temp.as_user(pg_temp.id('c'));
select public.join_with_code(pg_temp.code('mem'));
select pg_temp.as_user(pg_temp.id('co'));
select lives_ok(format($$select public.review_invite(%L, false)$$, pg_temp.invite_id('n', 'c')),
  'a co-host can turn a request down');
select ok(not pg_temp.in_night('n', 'c'), 'c did not get in');
select pg_temp.as_user(pg_temp.id('c'));
select is((select status from public.session_invites where invitee_id = pg_temp.id('c')), 'rejected',
  'c can see the answer');
select is((select count(*)::int from public.sessions where id = pg_temp.id('n')), 0,
  'after a no, c can no longer see the night');

-- Withdrawing your own request.
select pg_temp.as_user(pg_temp.id('d'));
select public.join_with_code(pg_temp.code('mem'));
select lives_ok(format($$select public.cancel_invite(%L)$$, pg_temp.invite_id('n', 'd')),
  'you can withdraw your own join request');
select is(pg_temp.invite_status('n', 'd'), 'canceled', 'the request is withdrawn');

-- Removed people need approval to come back, even with the host's code.
select pg_temp.as_user(pg_temp.id('host'));
select public.remove_participant(pg_temp.id('n'), pg_temp.id('a'));
select pg_temp.as_user(pg_temp.id('a'));
select is(pg_temp.join_status(pg_temp.code('host')), 'requested',
  'someone who was removed must be approved to rejoin');

-- A code stops working when its owner leaves.
select pg_temp.as_user(pg_temp.id('mem'));
select public.leave_session(pg_temp.id('n'));
select pg_temp.as_user(pg_temp.id('d'));
select throws_ok(format($$select public.join_with_code(%L)$$, pg_temp.code('mem')), '22023', 'invalid_invite',
  'a code from someone who left no longer works');

-- ---------------------------------------------------------------------------
-- Friends
-- ---------------------------------------------------------------------------
-- In the night now: host, co, b. Earlier: a (removed), mem (left).
select pg_temp.as_user(pg_temp.id('b'));
select throws_ok(format($$select public.send_friend_request(%L)$$, pg_temp.id('nobody')),
  '42501', 'not_allowed', 'you can only friend people you have been out with');
select throws_ok(format($$select public.send_friend_request(%L)$$, pg_temp.id('a')),
  '42501', 'not_allowed', 'a removed person does not count as having been out with you');
select throws_ok(format($$select public.send_friend_request(%L)$$, pg_temp.id('b')),
  '42501', 'not_allowed', 'you cannot friend yourself');
select is(public.send_friend_request(pg_temp.id('host')), 'pending', 'b sends the host a request');
select is(public.send_friend_request(pg_temp.id('host')), 'pending', 'sending twice is harmless');
select throws_ok(format($$insert into public.friendships (requester_id, addressee_id) values (auth.uid(), %L)$$, pg_temp.id('nobody')),
  '42501', null, 'cannot insert friendships directly');

select pg_temp.as_user(pg_temp.id('host'));
select is((select count(*)::int from public.friendships where addressee_id = auth.uid() and status = 'pending'), 1,
  'the host sees the request');
select lives_ok(format($$select public.respond_to_friend_request(%L, true)$$, pg_temp.id('b')),
  'the host accepts');
select ok(private.are_friends(pg_temp.id('host'), pg_temp.id('b')), 'they are friends');

-- Asking someone who already asked you makes you friends.
select pg_temp.as_user(pg_temp.id('co'));
select public.send_friend_request(pg_temp.id('b'));
select pg_temp.as_user(pg_temp.id('b'));
select is(public.send_friend_request(pg_temp.id('co')), 'accepted', 'mutual requests become a friendship');

-- Declined requests stay quiet.
select pg_temp.as_user(pg_temp.id('mem'));
select public.send_friend_request(pg_temp.id('host'));
select pg_temp.as_user(pg_temp.id('host'));
select public.respond_to_friend_request(pg_temp.id('mem'), false);
select pg_temp.as_user(pg_temp.id('mem'));
select is((select count(*)::int from public.friendships where requester_id = auth.uid()), 0,
  'the sender does not see that they were declined');
select is(public.send_friend_request(pg_temp.id('host')), 'pending', 'asking again looks pending…');
select pg_temp.as_user(pg_temp.id('host'));
select is((select count(*)::int from public.friendships where addressee_id = auth.uid() and status = 'pending'), 0,
  '…but does not bother the person who said no');

select pg_temp.as_user(pg_temp.id('nobody'));
select is((select count(*)::int from public.friendships), 0, 'strangers see no one''s friendships');

-- ---------------------------------------------------------------------------
-- In-app invites
-- ---------------------------------------------------------------------------
-- New night hosted by co, with b as a member. host and b are friends; co and b are friends.
select pg_temp.befriend('host', 'c');
select pg_temp.befriend('b', 'd');
select pg_temp.as_user(pg_temp.id('host'));
insert into ids select 'n2', (public.create_night('Saturday', null, now() + interval '1 day', now() + interval '1 day 5 hours')).id;
insert into codes select 'n2host', public.my_invite_code(pg_temp.id('n2'));
select pg_temp.as_user(pg_temp.id('b'));
select public.join_with_code(pg_temp.code('n2host'));

select pg_temp.as_user(pg_temp.id('host'));
select throws_ok(format($$select public.invite_friends(%L, array[%L]::uuid[])$$, pg_temp.id('n2'), pg_temp.id('nobody')),
  '42501', 'not_friends', 'you can only invite friends in the app');
select is(public.invite_friends(pg_temp.id('n2'), array[pg_temp.id('c'), pg_temp.id('c')]), 1,
  'the host invites a friend (duplicates ignored)');
select is(pg_temp.invite_status('n2', 'c'), 'pending', 'a host''s invite goes straight to the friend');
select is(public.invite_friends(pg_temp.id('n2'), array[pg_temp.id('c')]), 0, 'inviting again is harmless');

select pg_temp.as_user(pg_temp.id('c'));
select is((select count(*)::int from public.sessions where id = pg_temp.id('n2')), 1, 'c can see the night they''re invited to');
select is((select count(*)::int from public.session_participants where session_id = pg_temp.id('n2')), 2,
  '…and who is going');
select lives_ok(format($$select public.respond_to_invite(%L, true)$$, pg_temp.invite_id('n2', 'c')), 'c accepts');
select ok(pg_temp.in_night('n2', 'c'), 'c is in');

-- A member's invite waits for the host, then the friend.
select pg_temp.as_user(pg_temp.id('b'));
select is(public.invite_friends(pg_temp.id('n2'), array[pg_temp.id('d')]), 1, 'a member invites their friend');
select is(pg_temp.invite_status('n2', 'd'), 'awaiting_host', 'it waits for the host');
select pg_temp.as_user(pg_temp.id('d'));
select is((select count(*)::int from public.session_invites
           where invitee_id = auth.uid() and session_id = pg_temp.id('n2')), 0,
  'the friend does not see it until the host says yes');
select is((select count(*)::int from public.sessions where id = pg_temp.id('n2')), 0, '…or the night');
select throws_ok(format($$select public.respond_to_invite(%L, true)$$, pg_temp.invite_id('n2', 'd')),
  '22023', 'invite_not_open', 'the friend cannot accept before the host approves');
select pg_temp.as_user(pg_temp.id('host'));
select lives_ok(format($$select public.review_invite(%L, true)$$, pg_temp.invite_id('n2', 'd')), 'the host approves');
select is(pg_temp.invite_status('n2', 'd'), 'pending', 'now it goes to the friend');
select ok(not pg_temp.in_night('n2', 'd'), 'approval alone does not put them in');
select pg_temp.as_user(pg_temp.id('d'));
select lives_ok(format($$select public.respond_to_invite(%L, false)$$, pg_temp.invite_id('n2', 'd')), 'the friend can decline');
select is(pg_temp.invite_status('n2', 'd'), 'declined', 'declined');

select pg_temp.as_user(pg_temp.id('nobody'));
select is((select count(*)::int from public.session_invites where session_id = pg_temp.id('n2')), 0,
  'outsiders cannot see a night''s invites');

-- ---------------------------------------------------------------------------
-- Limits and endings
-- ---------------------------------------------------------------------------
-- Fill n2 to 10 (host, b, c + 7 more), then the 11th is turned away.
select pg_temp.as_admin();
insert into ids select 'x' || i, pg_temp.new_user('x' || i || '@test.local') from generate_series(1, 8) i;
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, k, pg_temp.id('lsu'), now() from ids where k like 'x%';
insert into public.session_participants (session_id, user_id)
  select pg_temp.id('n2'), v from ids where k in ('x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7');
select pg_temp.as_user(pg_temp.id('x8'));
select throws_ok(format($$select public.join_with_code(%L)$$, pg_temp.code('n2host')), '23514', 'night_full',
  'the 11th person cannot join');

-- One live night at a time: a, who is in no live night, can join; b (in live n) cannot join a live n2.
select pg_temp.as_user(pg_temp.id('host'));
select public.start_session(pg_temp.id('n'));
select pg_temp.as_admin();
delete from public.session_participants where session_id = pg_temp.id('n2') and user_id = pg_temp.id('x7');
update public.sessions set status = 'active', started_at = now(), auto_end_at = now() + interval '6 hours'
  where id = pg_temp.id('n2');
select pg_temp.as_user(pg_temp.id('co'));
select throws_ok(format($$select public.join_with_code(%L)$$, pg_temp.code('n2host')), '23505', 'already_out',
  'you cannot join a second live night while you are out');

-- Ending a night closes its open invites and kills its codes.
select pg_temp.as_user(pg_temp.id('host'));
select public.invite_friends(pg_temp.id('n'), array[pg_temp.id('c')]);
select public.end_session(pg_temp.id('n'));
select pg_temp.as_admin();
select is((select count(*)::int from public.session_invites
           where session_id = pg_temp.id('n') and status in ('awaiting_host', 'pending')), 0,
  'ending a night closes its open invites');
select pg_temp.as_admin();
select is((select count(*)::int from public.session_invite_codes where session_id = pg_temp.id('n')), 0,
  'ending a night deletes its codes');
select pg_temp.as_user(pg_temp.id('d'));
select throws_ok(format($$select public.join_with_code(%L)$$, pg_temp.code('host')), '22023', 'invalid_invite',
  'a code for an ended night does not work');

-- Removing a friend.
select pg_temp.as_user(pg_temp.id('b'));
select lives_ok(format($$select public.remove_friend(%L)$$, pg_temp.id('host')), 'you can unfriend someone');
select ok(not private.are_friends(pg_temp.id('host'), pg_temp.id('b')), 'they are no longer friends');

select pg_temp.as_user(null);
select throws_ok($$select public.join_with_code('ABCDEFGH')$$, '42501', null, 'signed-out users cannot use codes');

select * from finish();
rollback;
