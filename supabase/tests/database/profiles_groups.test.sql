-- RLS and rules for profiles, groups, members, invites (M1).
begin;
select plan(51);

-- ---------------------------------------------------------------------------
-- Test helpers
-- ---------------------------------------------------------------------------
create function pg_temp.new_user(p_email text) returns uuid language sql as $$
  insert into auth.users (id, email, aud, role)
  values (gen_random_uuid(), p_email, 'authenticated', 'authenticated')
  returning id
$$;

-- Act as a signed-in user (or signed out with null).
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

grant execute on all functions in schema pg_temp to anon, authenticated;

create temp table ids (k text primary key, v uuid);
grant all on ids to anon, authenticated;

insert into ids values
  ('alice', pg_temp.new_user('alice@test.local')),
  ('bob',   pg_temp.new_user('bob@test.local')),
  ('carol', pg_temp.new_user('carol@test.local')),
  ('dave',  pg_temp.new_user('dave@test.local')),
  ('lsu',   (select id from public.campuses where slug = 'lsu'));

create function pg_temp.id(p_k text) returns uuid language sql stable as $$
  select v from ids where k = p_k
$$;
grant execute on function pg_temp.id(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.profiles'::regclass, 'public.groups'::regclass,
                         'public.group_members'::regclass, 'public.group_invites'::regclass)),
          'RLS is enabled on all M1 tables');

select hasnt_column('public', 'profiles', 'birth_date', 'birth date is never stored');

-- ---------------------------------------------------------------------------
-- Signup and the 18+ gate
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('alice'));

select throws_ok(
  format($$select public.complete_signup('Alice', (current_date - interval '17 years')::date, %L)$$, pg_temp.id('lsu')),
  '22023', 'age_requirement_not_met', 'under-18 signup is rejected');

select throws_ok(
  format($$select public.complete_signup('Alice', (current_date - interval '18 years' + interval '1 day')::date, %L)$$, pg_temp.id('lsu')),
  '22023', 'age_requirement_not_met', 'one day short of 18 is rejected');

select throws_ok(
  format($$select public.complete_signup('Alice', (current_date + 1), %L)$$, pg_temp.id('lsu')),
  '22023', 'invalid_birth_date', 'future birth date is rejected');

select throws_ok(
  $$select public.complete_signup('Alice', date '2000-01-01', gen_random_uuid())$$,
  '22023', 'invalid_campus', 'unknown campus is rejected');

select lives_ok(
  format($$select public.complete_signup('Alice', (current_date - interval '18 years')::date, %L)$$, pg_temp.id('lsu')),
  'exactly 18 today can sign up');

select throws_ok(
  format($$select public.complete_signup('Alice again', date '2000-01-01', %L)$$, pg_temp.id('lsu')),
  '23505', 'profile_already_exists', 'cannot sign up twice');

select throws_ok(
  $$insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
    values (auth.uid(), 'x', (select id from public.campuses limit 1), now())$$,
  '42501', null, 'cannot insert a profile directly (skipping the age gate)');

select throws_ok(
  $$update public.profiles set age_confirmed_at = now() where id = auth.uid()$$,
  '42501', null, 'cannot update profile columns directly');

select is((select display_name from public.profiles where id = auth.uid()), 'Alice', 'can read own profile');

select lives_ok(
  format($$select public.update_profile('  Ali  ', %L)$$, pg_temp.id('lsu')),
  'can update own name');
select is((select display_name from public.profiles where id = auth.uid()), 'Ali', 'name is trimmed');

select pg_temp.as_user(pg_temp.id('bob'));
select throws_ok($$select public.create_group('Bob crew')$$, '42501', 'profile_required',
  'cannot create a group before finishing signup');
select public.complete_signup('Bob', date '2001-05-05', pg_temp.id('lsu'));
select pg_temp.as_user(pg_temp.id('carol'));
select public.complete_signup('Carol', date '2002-02-02', pg_temp.id('lsu'));
select pg_temp.as_user(pg_temp.id('dave'));
select public.complete_signup('Dave', date '2003-03-03', pg_temp.id('lsu'));

select pg_temp.as_user(pg_temp.id('bob'));
select is((select count(*)::int from public.profiles where id = pg_temp.id('alice')), 0,
  'strangers cannot see each other''s profiles');

-- ---------------------------------------------------------------------------
-- Groups and invites
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('alice'));
insert into ids select 'g', (public.create_group('Friday crew')).id;

select is(private.group_role(pg_temp.id('g')), 'owner', 'creator becomes owner');

select throws_ok($$insert into public.groups (name) values ('sneaky')$$, '42501', null,
  'cannot insert groups directly');
select throws_ok(
  format($$insert into public.group_members (group_id, user_id) values (%L, %L)$$, pg_temp.id('g'), pg_temp.id('bob')),
  '42501', null, 'cannot insert memberships directly');

insert into ids select 'inv', (public.create_invite(pg_temp.id('g'))).id;
select matches((select code from public.group_invites where id = pg_temp.id('inv')),
  '^[A-HJ-NP-Z2-9]{8}$', 'invite code is 8 unambiguous characters');
select ok((select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'
           from public.group_invites where id = pg_temp.id('inv')), 'invite expires in 7 days');

create temp table codes as select code from public.group_invites where id = pg_temp.id('inv');
alter table codes add column k text;
update codes set k = 'inv';
grant all on codes to anon, authenticated;

-- Non-member
select pg_temp.as_user(pg_temp.id('bob'));
select is((select count(*)::int from public.groups where id = pg_temp.id('g')), 0, 'non-member cannot see the group');
select is((select count(*)::int from public.group_members where group_id = pg_temp.id('g')), 0, 'non-member cannot see members');
select is((select count(*)::int from public.group_invites where group_id = pg_temp.id('g')), 0, 'non-member cannot see invites');
select throws_ok(format($$select public.create_invite(%L)$$, pg_temp.id('g')), '42501', 'not_allowed',
  'non-member cannot create invites');

-- Join
select throws_ok($$select public.join_group('ZZZZZZZZ')$$, '22023', 'invalid_invite', 'unknown code fails');
select is(public.join_group(lower((select code from codes where k = 'inv'))), pg_temp.id('g'), 'can join with a code (case-insensitive)');
select is(public.join_group((select code from codes where k = 'inv')), pg_temp.id('g'), 'joining twice is harmless');
select is((select count(*)::int from public.group_members where group_id = pg_temp.id('g')), 2, 'member sees the member list');
select is((select count(*)::int from public.profiles where id = pg_temp.id('alice')), 1, 'group-mates can see each other''s profiles');
select is((select count(*)::int from public.group_invites where group_id = pg_temp.id('g')), 0, 'regular members cannot see invite codes');

-- Roles
select throws_ok(format($$select public.set_member_role(%L, %L, 'admin')$$, pg_temp.id('g'), pg_temp.id('bob')),
  '42501', 'not_allowed', 'member cannot change roles');
select throws_ok(format($$update public.group_members set role = 'owner' where user_id = %L$$, pg_temp.id('bob')),
  '42501', null, 'member cannot update roles directly');

select pg_temp.as_user(pg_temp.id('carol'));
select public.join_group((select code from codes where k = 'inv'));

select pg_temp.as_user(pg_temp.id('alice'));
select lives_ok(format($$select public.set_member_role(%L, %L, 'admin')$$, pg_temp.id('g'), pg_temp.id('bob')),
  'owner can make someone admin');

select pg_temp.as_user(pg_temp.id('bob'));
select throws_ok(format($$select public.set_member_role(%L, %L, 'admin')$$, pg_temp.id('g'), pg_temp.id('carol')),
  '42501', 'not_allowed', 'admin cannot change roles');
select throws_ok(format($$select public.remove_member(%L, %L)$$, pg_temp.id('g'), pg_temp.id('alice')),
  '42501', 'not_allowed', 'admin cannot remove the owner');
select lives_ok(format($$select public.remove_member(%L, %L)$$, pg_temp.id('g'), pg_temp.id('carol')),
  'admin can remove a regular member');

select pg_temp.as_user(pg_temp.id('carol'));
select is((select count(*)::int from public.groups where id = pg_temp.id('g')), 0, 'removed member loses access');

-- Revoked and expired invites
select pg_temp.as_user(pg_temp.id('alice'));
select public.revoke_invite(pg_temp.id('inv'));
select pg_temp.as_user(pg_temp.id('carol'));
select throws_ok(format($$select public.join_group(%L)$$, (select code from codes where k = 'inv')), '22023', 'invalid_invite',
  'revoked code fails');

select pg_temp.as_user(pg_temp.id('alice'));
insert into ids select 'inv2', (public.create_invite(pg_temp.id('g'))).id;
insert into codes select code, 'inv2' from public.group_invites where id = pg_temp.id('inv2');
select pg_temp.as_admin();
update public.group_invites set expires_at = now() - interval '1 second' where id = pg_temp.id('inv2');
select pg_temp.as_user(pg_temp.id('carol'));
select throws_ok(
  format($$select public.join_group(%L)$$, (select code from codes where k = 'inv2')),
  '22023', 'invalid_invite', 'expired code fails');

-- Group cap of 10
select pg_temp.as_admin();
insert into ids select 'filler' || n, pg_temp.new_user('filler' || n || '@test.local') from generate_series(1, 9) n;
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, k, pg_temp.id('lsu'), now() from ids where k like 'filler%';
-- alice + bob are in; add 8 fillers to reach 10.
insert into public.group_members (group_id, user_id)
  select pg_temp.id('g'), v from ids where k like 'filler%' and k <> 'filler9';
select pg_temp.as_user(pg_temp.id('alice'));
insert into ids select 'inv3', (public.create_invite(pg_temp.id('g'))).id;
insert into codes select code, 'inv3' from public.group_invites where id = pg_temp.id('inv3');
select pg_temp.as_user(pg_temp.id('filler9'));
select throws_ok(
  format($$select public.join_group(%L)$$, (select code from codes where k = 'inv3')),
  '23514', 'group_full', 'the 11th person cannot join');

-- ---------------------------------------------------------------------------
-- Leaving and ownership hand-off
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('alice'));
select lives_ok(format($$select public.leave_group(%L)$$, pg_temp.id('g')), 'owner can leave instantly');
select is((select count(*)::int from public.groups where id = pg_temp.id('g')), 0, 'owner who left loses access');

select pg_temp.as_user(pg_temp.id('bob'));
select is(private.group_role(pg_temp.id('g')), 'owner', 'admin is promoted to owner when the owner leaves');

-- Last member leaving deletes the group
select pg_temp.as_user(pg_temp.id('dave'));
insert into ids select 'solo', (public.create_group('Just me')).id;
select public.leave_group(pg_temp.id('solo'));
select pg_temp.as_admin();
select is((select count(*)::int from public.groups where id = pg_temp.id('solo')), 0,
  'group is deleted when its last member leaves');

-- ---------------------------------------------------------------------------
-- Account deletion
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('bob'));
select lives_ok($$select public.delete_my_account()$$, 'user can delete their account');

select pg_temp.as_admin();
select is((select count(*)::int from auth.users where id = pg_temp.id('bob')), 0, 'auth user is gone');
select is((select count(*)::int from public.profiles where id = pg_temp.id('bob')), 0, 'profile is gone');
select is((select count(*)::int from public.group_members where user_id = pg_temp.id('bob')), 0, 'memberships are gone');
select is((select count(*)::int from public.group_members where group_id = pg_temp.id('g') and role = 'owner'), 1,
  'the group they owned still has an owner');

-- ---------------------------------------------------------------------------
-- Signed-out access
-- ---------------------------------------------------------------------------
select pg_temp.as_user(null);
select throws_ok($$select count(*) from public.profiles$$, '42501', null, 'signed-out users cannot read profiles');
select throws_ok($$select public.create_group('x')$$, '42501', null, 'signed-out users cannot call group functions');

select * from finish();
rollback;
