-- Saved Home (M9): only you can see it; bad input is refused; it goes with your account.
begin;
select plan(13);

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

insert into ids values
  ('clay', pg_temp.new_user('clay@test.local')),
  ('ana',  pg_temp.new_user('ana@test.local'));

select ok((select relrowsecurity from pg_class where oid = 'public.home_places'::regclass), 'RLS is enabled on home_places');

select pg_temp.as_user(null);
select throws_ok($$select public.set_home('Dorm', 30.41, -91.18)$$, '42501', null, 'signed-out people can''t set a Home');

select pg_temp.as_user(pg_temp.id('clay'));
select throws_ok($$select public.set_home('', 30.41, -91.18)$$, '22023', 'invalid_home_name', 'Home needs a name');
select throws_ok($$select public.set_home('Dorm', 95, -91.18)$$, '22023', 'invalid_location', 'latitude must be real');
select throws_ok($$select public.set_home('Dorm', 30.41, null)$$, '22023', 'invalid_location', 'both coordinates are needed');
select throws_ok($$insert into public.home_places (user_id, name, latitude, longitude) values (auth.uid(), 'x', 1, 1)$$,
  '42501', null, 'Home is only set through set_home');

select is((public.set_home('  Pentagon, Building 3 ', 30.4085, -91.1792)).name, 'Pentagon, Building 3', 'Clay saves a Home (trimmed)');
select is((public.set_home('Apartment', 30.40, -91.17)).name, 'Apartment', 'saving again replaces it');
select is((select count(*)::int from public.home_places), 1, 'Clay sees one Home: his own');

select pg_temp.as_user(pg_temp.id('ana'));
select is((select count(*)::int from public.home_places), 0, 'nobody else can see Clay''s Home');
select public.clear_home();
select pg_temp.as_admin();
select is((select count(*)::int from public.home_places where user_id = pg_temp.id('clay')), 1,
  'clearing only clears your own');

select pg_temp.as_user(pg_temp.id('clay'));
select public.clear_home();
select is((select count(*)::int from public.home_places), 0, 'Clay clears his Home');

select public.set_home('Dorm', 30.41, -91.18);
select pg_temp.as_admin();
delete from auth.users where id = pg_temp.id('clay');
select is((select count(*)::int from public.home_places where user_id = pg_temp.id('clay')), 0,
  'deleting the account deletes the Home');

select * from finish();
rollback;
